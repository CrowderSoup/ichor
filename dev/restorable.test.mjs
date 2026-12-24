import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { restorable } from "../tools/restorable.mjs";

const post = "It''s\nCREATE TRIGGER in a post;\nINSERT INTO nothing;\nCREATE VIEW too -- \"";
const sql = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE a (x TEXT, b INTEGER REFERENCES b(id));
INSERT INTO "a" VALUES('${post}',1);
CREATE TABLE b (id INTEGER PRIMARY KEY);
INSERT INTO "b" VALUES(1);
CREATE INDEX a_x ON a (x);
CREATE TRIGGER t INSTEAD OF INSERT ON v
BEGIN
  -- it's a comment
INSERT INTO a VALUES (NEW.x, 1);
END;
CREATE VIEW v AS
  SELECT x FROM a;`;

/** Like D1: links between tables are looked at, in one transaction. */
function load(text) {
	const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
	db.exec(`BEGIN; ${text}\nCOMMIT;`);
	return db;
}

test("an export with things before what they need can be loaded", () => {
	assert.throws(() => load(sql), /no such table: main\.b/);
	const db = load(restorable(sql));
	db.exec("INSERT INTO v VALUES ('new')");
	assert.deepEqual(db.prepare("SELECT x FROM a").all().map((r) => r.x), [post.replace("''", "'"), "new"]);
	assert.equal(restorable(restorable(sql)), restorable(sql));
});
