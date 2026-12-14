-- Store only reconstructed MP4 videos; input MOV is converted before insertion.
ALTER TABLE storage_files DROP CONSTRAINT IF EXISTS storage_files_content_type_check;
ALTER TABLE storage_files ADD CONSTRAINT storage_files_content_type_check
 CHECK (content_type IN ('image/png','image/jpeg','application/pdf','video/mp4'));
