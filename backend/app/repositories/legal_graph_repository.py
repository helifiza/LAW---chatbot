from __future__ import annotations

import re
import unicodedata
import uuid
from typing import Sequence

from app.domain.models import utc_now
from app.domain.legal_document import (
    matches_legal_reference,
    normalize_document_type_filter,
    reference_key,
)
from app.repositories.database import Repository


RELATION_MIGRATION = {
    "AMENDS": "SUA_DOI", "SUPPLEMENTS": "BO_SUNG", "REPEALS": "BAI_BO",
    "PARTIALLY_REPEALS": "BAI_BO_MOT_PHAN", "REPLACES": "THAY_THE",
    "SUSPENDS": "DINH_CHI", "EXTENDS": "GIA_HAN", "GUIDES": "HUONG_DAN_THI_HANH",
    "DETAILS": "QUY_DINH_CHI_TIET", "BASED_ON": "CAN_CU", "CONSOLIDATES": "HOP_NHAT",
    "can_cu": "CAN_CU", "thay_the": "THAY_THE", "bai_bo": "BAI_BO",
    "sua_doi_bo_sung": "SUA_DOI_BO_SUNG", "huong_dan_thi_hanh": "HUONG_DAN_THI_HANH",
}


class LegalGraphRepository(Repository):
    """Persistent graph: one canonical legal document can have many uploaded versions."""

    def upsert_uploaded_document(self, metadata: dict) -> str:
        now = utc_now().isoformat()
        with self._connection() as connection:
            row = connection.execute(
                "SELECT legal_document_id id FROM legal_document_versions WHERE upload_document_id=%s",
                (metadata["upload_document_id"],)).fetchone()
            if row is None and metadata.get("normalized_document_number"):
                row = connection.execute(
                    "SELECT id FROM legal_documents WHERE history_id=%s AND normalized_document_number=%s ORDER BY created_at LIMIT 1",
                    (metadata["history_id"], metadata["normalized_document_number"])).fetchone()
            legal_id = str(row["id"]) if row else str(uuid.uuid4())
            fields = (
                metadata.get("document_number"), metadata.get("normalized_document_number"),
                metadata.get("document_type"), metadata.get("title"), metadata.get("issuing_authority"),
                metadata.get("signer"), metadata.get("issued_date"), metadata.get("effective_date"),
                metadata.get("expiry_date"), metadata.get("primary_linh_vuc_code"),
                metadata.get("status_declared"), metadata.get("file_checksum"),
                float(metadata.get("extraction_confidence") or 0),
                metadata.get("verification_status", "extracted"), now,
            )
            if row:
                connection.execute("""UPDATE legal_documents SET document_number=%s,normalized_document_number=%s,
                  document_type=%s,title=%s,issuing_authority=%s,signer=%s,issued_date=%s,effective_date=%s,expiry_date=%s,
                  primary_linh_vuc_code=%s,status_declared=%s,source_type='user_upload',file_checksum=%s,
                  extraction_confidence=%s,verification_status=%s,updated_at=%s WHERE id=%s""", (*fields, legal_id))
            else:
                connection.execute("""INSERT INTO legal_documents
                  (id,history_id,document_number,normalized_document_number,document_type,title,
                   issuing_authority,signer,issued_date,effective_date,expiry_date,primary_linh_vuc_code,
                   status_declared,source_type,file_checksum,extraction_confidence,verification_status,created_at,updated_at)
                  VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'user_upload',%s,%s,%s,%s,%s)""",
                  (legal_id, metadata["history_id"], *fields[:-1], now, now))
            connection.execute("UPDATE legal_document_versions SET is_latest=0 WHERE legal_document_id=%s", (legal_id,))
            connection.execute("""INSERT INTO legal_document_versions
              (id,legal_document_id,upload_document_id,file_name,file_checksum,is_latest,created_at)
              VALUES(%s,%s,%s,%s,%s,1,%s) ON CONFLICT(upload_document_id) DO UPDATE SET
              legal_document_id=excluded.legal_document_id,file_name=excluded.file_name,
              file_checksum=excluded.file_checksum,is_latest=1""",
              (str(uuid.uuid4()),legal_id,metadata["upload_document_id"],metadata.get("file_name") or "",
               metadata.get("file_checksum") or "",now))
        return legal_id

    def replace_fields(self, document_id: str, fields: Sequence[tuple[str,bool,float]]) -> None:
        with self._connection() as c:
            c.execute("DELETE FROM legal_document_fields WHERE document_id=%s", (document_id,))
            c.cursor().executemany("INSERT INTO legal_document_fields VALUES(%s,%s,%s,%s)",
                          [(document_id,code,int(primary),confidence) for code,primary,confidence in fields])

    def replace_metadata_evidence(self, document_id: str, evidence: Sequence[dict]) -> None:
        with self._connection() as c:
            c.execute("DELETE FROM legal_metadata_evidence WHERE document_id=%s", (document_id,))
            now = utc_now().isoformat()
            c.cursor().executemany("""INSERT INTO legal_metadata_evidence VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,1,%s)""",
                [(str(uuid.uuid4()),document_id,e["upload_document_id"],e["field_name"],e["field_value"],
                  e["element_id"],e["page_number"],e["page_end_number"],e["quote"],e["quote_hash"],now)
                 for e in evidence])

    def replace_provisions(self, document_id: str, provisions: Sequence[dict]) -> None:
        with self._connection() as c:
            c.execute("DELETE FROM legal_provisions WHERE document_id=%s", (document_id,))
            now = utc_now().isoformat()
            for p in provisions:
                c.execute("""INSERT INTO legal_provisions VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                  (p["id"],document_id,p.get("parent_provision_id"),p["provision_type"],p.get("article_number"),
                   p.get("clause_number"),p.get("point_number"),p.get("heading"),p["element_id"],p["page_number"],
                   p["page_end_number"],p["text"],p["text_hash"],now))

    def list_provisions(self, document_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("SELECT * FROM legal_provisions WHERE document_id=%s ORDER BY page_number,article_number,clause_number,point_number",(document_id,),limit,offset)

    @staticmethod
    def _part(value: str, pattern: str) -> str|None:
        value = "".join(c for c in unicodedata.normalize("NFD",value.lower()) if unicodedata.category(c)!="Mn").replace("đ", "d")
        match = re.search(pattern,value)
        return match.group(1) if match else None

    def resolve_provision_ids(self, document_id: str, references: Sequence[str]) -> list[str]:
        result: list[str] = []
        with self._connection() as c:
            for ref in references:
                article=self._part(ref,r"dieu\s+(\d+[a-z]?)"); clause=self._part(ref,r"khoan\s+(\d+)"); point=self._part(ref,r"diem\s+([a-z])")
                if not article: continue
                sql="SELECT id FROM legal_provisions WHERE document_id=%s AND lower(article_number)=lower(%s)"; params=[document_id,article]
                if clause: sql+=" AND lower(clause_number)=lower(%s)"; params.append(clause)
                if point: sql+=" AND lower(point_number)=lower(%s)"; params.append(point)
                row=c.execute(sql+" ORDER BY provision_type DESC LIMIT 1",params).fetchone()
                if row: result.append(str(row["id"]))
        return list(dict.fromkeys(result))

    def resolve_or_create_reference(self, history_id: str, document_number: str, normalized_number: str) -> str:
        with self._connection() as c:
            row=c.execute("SELECT id FROM legal_documents WHERE history_id=%s AND normalized_document_number=%s ORDER BY created_at LIMIT 1",(history_id,normalized_number)).fetchone()
            if row: return str(row["id"])
            legal_id,now=str(uuid.uuid4()),utc_now().isoformat()
            c.execute("""INSERT INTO legal_documents(id,history_id,document_number,normalized_document_number,
              source_type,extraction_confidence,verification_status,created_at,updated_at)
              VALUES(%s,%s,%s,%s,'referenced_only',1,'referenced_only',%s,%s)""",(legal_id,history_id,document_number,normalized_number,now,now))
            return legal_id

    def replace_outgoing_relations(self, history_id: str, source_document_id: str, relations: Sequence[dict]) -> None:
        with self._connection() as c:
            c.execute("DELETE FROM legal_relations WHERE history_id=%s AND source_document_id=%s",(history_id,source_document_id)); now=utc_now().isoformat()
            for item in relations:
                relation_id=str(uuid.uuid4())
                c.execute("""INSERT INTO legal_relations(id,history_id,source_document_id,target_document_id,relation_type,
                  relation_effective_date,affected_provisions,raw_target_reference,confidence,created_at) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                  (relation_id,history_id,source_document_id,item["target_document_id"],item["relation_type"],item.get("relation_effective_date"),
                   item.get("affected_provisions"),item["raw_target_reference"],item["confidence"],now))
                e=item["evidence"]
                c.execute("""INSERT INTO legal_relation_evidence VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,1,%s)""",
                  (str(uuid.uuid4()),relation_id,e["upload_document_id"],e["element_id"],e["page_number"],e["page_end_number"],
                   e["quote"],e["quote_hash"],e["extractor"],e.get("model"),now))
                c.cursor().executemany("INSERT INTO legal_relation_provisions VALUES(%s,%s,%s) ON CONFLICT DO NOTHING",
                              [(relation_id,pid,item["relation_type"]) for pid in item.get("target_provision_ids",[])])

    def _paged(self, sql: str, params: Sequence[object], limit: int|None, offset: int) -> list[dict]:
        values=list(params)
        if limit is not None: sql+=" LIMIT %s OFFSET %s"; values.extend((limit,offset))
        with self._connection() as c: return [dict(r) for r in c.execute(sql,values).fetchall()]

    def list_documents(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        rows = self._paged("""SELECT ld.*,(SELECT v.upload_document_id FROM legal_document_versions v WHERE v.legal_document_id=ld.id
          ORDER BY v.is_latest DESC,v.created_at DESC LIMIT 1) latest_upload_document_id FROM legal_documents ld
          WHERE ld.history_id=%s ORDER BY ld.created_at""",(history_id,),limit,offset)
        for row in rows:
            row["upload_document_id"] = row.pop("latest_upload_document_id")
        return rows
    def list_versions(self, document_id: str) -> list[dict]:
        return self._paged("SELECT * FROM legal_document_versions WHERE legal_document_id=%s ORDER BY created_at",(document_id,),None,0)
    def get_document(self, document_id: str) -> dict | None:
        rows = self._paged("SELECT * FROM legal_documents WHERE id=%s", (document_id,), 1, 0)
        return rows[0] if rows else None
    def list_upload_document_ids_by_types(
        self,
        history_id: str,
        document_type_filter: Sequence[str],
    ) -> set[str]:
        allowed = set(normalize_document_type_filter(document_type_filter))
        if not allowed:
            return set()
        rows = self._paged(
            """SELECT v.upload_document_id,ld.document_type
               FROM legal_documents ld
               JOIN legal_document_versions v ON v.legal_document_id=ld.id
               WHERE ld.history_id=%s""",
            (history_id,), None, 0,
        )
        return {
            str(row["upload_document_id"])
            for row in rows
            if row.get("document_type") in allowed
        }
    def get_version_checksum(self, upload_id: str) -> str|None:
        rows=self._paged("SELECT file_checksum FROM legal_document_versions WHERE upload_document_id=%s",(upload_id,),1,0)
        return str(rows[0]["file_checksum"]) if rows else None
    def is_latest_version(self, upload_id: str) -> bool:
        rows=self._paged("SELECT is_latest FROM legal_document_versions WHERE upload_document_id=%s",(upload_id,),1,0)
        return bool(rows and rows[0]["is_latest"])
    def list_relations(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("SELECT * FROM legal_relations WHERE history_id=%s ORDER BY created_at",(history_id,),limit,offset)
    def list_fields(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("SELECT f.* FROM legal_document_fields f JOIN legal_documents d ON d.id=f.document_id WHERE d.history_id=%s ORDER BY f.document_id,f.is_primary DESC",(history_id,),limit,offset)
    def list_all_provisions(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("SELECT p.* FROM legal_provisions p JOIN legal_documents d ON d.id=p.document_id WHERE d.history_id=%s ORDER BY p.document_id,p.page_number",(history_id,),limit,offset)
    def list_evidence(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("SELECT e.* FROM legal_relation_evidence e JOIN legal_relations r ON r.id=e.relation_id WHERE r.history_id=%s ORDER BY e.created_at",(history_id,),limit,offset)
    def list_metadata_evidence(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("SELECT e.* FROM legal_metadata_evidence e JOIN legal_documents d ON d.id=e.document_id WHERE d.history_id=%s ORDER BY e.created_at",(history_id,),limit,offset)
    def list_relation_details(
        self,
        history_id: str,
        document_type_filter: Sequence[str] | None = None,
    ) -> list[dict]:
        details = self._paged("""SELECT r.*,sd.document_number source_number,td.document_number target_number,
          sd.document_type source_document_type,td.document_type target_document_type,v.file_name source_file_name,
          e.upload_document_id,e.element_id,e.page_number,e.page_end_number,e.quote FROM legal_relations r
          JOIN legal_documents sd ON sd.id=r.source_document_id JOIN legal_documents td ON td.id=r.target_document_id
          JOIN legal_relation_evidence e ON e.relation_id=r.id LEFT JOIN legal_document_versions v ON v.upload_document_id=e.upload_document_id
          WHERE r.history_id=%s ORDER BY r.created_at""",(history_id,),None,0)
        allowed = set(normalize_document_type_filter(document_type_filter))
        if not allowed:
            return details
        return [
            item for item in details
            if item.get("source_document_type") in allowed
            or item.get("target_document_type") in allowed
        ]
    def find_canonical_documents(
        self,
        history_id: str,
        references: Sequence[str],
        document_type_filter: Sequence[str] | None = None,
    ) -> list[dict]:
        needles = [r for r in references if reference_key(r)]
        docs=self.list_documents(history_id)
        allowed = set(normalize_document_type_filter(document_type_filter))
        if allowed:
            docs = [d for d in docs if d.get("document_type") in allowed]
        return docs if not needles else [
            d for d in docs
            if any(matches_legal_reference(n, d.get("document_number"), d.get("title")) for n in needles)
        ]
    def list_incoming_relation_details(self, history_id: str, target_id: str) -> list[dict]:
        return [r for r in self.list_relation_details(history_id) if r["target_document_id"]==target_id]
    def list_relation_provisions(self, history_id: str, limit: int|None=None, offset: int=0) -> list[dict]:
        return self._paged("""SELECT rp.* FROM legal_relation_provisions rp
          JOIN legal_relations r ON r.id=rp.relation_id WHERE r.history_id=%s
          ORDER BY rp.relation_id,rp.target_provision_id""",(history_id,),limit,offset)
    def count(self, table: str, history_id: str) -> int:
        queries={
          "legal_documents":"SELECT count(*) FROM legal_documents WHERE history_id=%s",
          "legal_relations":"SELECT count(*) FROM legal_relations WHERE history_id=%s",
          "legal_provisions":"SELECT count(*) FROM legal_provisions p JOIN legal_documents d ON d.id=p.document_id WHERE d.history_id=%s"}
        if table not in queries: raise ValueError("Unsupported table")
        with self._connection() as c: return int(c.execute(queries[table],(history_id,)).fetchone()["count"])
