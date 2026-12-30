-- Whether a plugin is on. NULL is not decided yet: Ichor does that the next time it looks, and then the goals move
-- into the tables of their plugin (app/plugins/moved.blood).
ALTER TABLE plugins ADD COLUMN is_on INTEGER;
