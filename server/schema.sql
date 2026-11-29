-- ตารางเดียว เก็บระเบียนที่เข้ารหัสแล้วของทุก "space" (1 space = 1 รหัสซิงค์)
CREATE TABLE IF NOT EXISTS records (
  space TEXT NOT NULL,
  tbl   TEXT NOT NULL,
  id    TEXT NOT NULL,
  u     INTEGER NOT NULL,   -- updatedAt จากไคลเอนต์ (ใช้ตัดสิน last-write-wins)
  d     INTEGER NOT NULL DEFAULT 0, -- 1 = ถูกลบ (tombstone)
  p     TEXT NOT NULL,      -- payload ที่เข้ารหัส AES-GCM แล้ว (base64)
  seq   INTEGER NOT NULL,   -- ลำดับการเปลี่ยนแปลงภายใน space (ใช้เป็น cursor)
  PRIMARY KEY (space, tbl, id)
);
CREATE INDEX IF NOT EXISTS records_space_seq ON records (space, seq);
