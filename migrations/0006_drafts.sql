-- Draft text and Buffer state belong to each targeted meme/channel pair.
ALTER TABLE judgment_channels ADD COLUMN draft_text TEXT;
ALTER TABLE judgment_channels ADD COLUMN draft_state TEXT;
ALTER TABLE judgment_channels ADD COLUMN draft_at TEXT;
