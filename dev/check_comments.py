#!/usr/bin/env python3
"""Check the comment form, with a pretend Turnstile and Akismet.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_comments.py [http://localhost:8787]
"""
import json

from checks import BASE, answers, check, db, done, got, http_, one

POST = "/blog/post/hello-from-blood/"
SEND = POST + "comment/"
SAME = {"Sec-Fetch-Site": "same-origin", "User-Agent": "Checker/1", "Referer": BASE + POST}
TURNSTILE = "/challenges.cloudflare.com/turnstile/v0/siteverify"
AKISMET = "/akismet-key.rest.akismet.com/1.1/comment-check"
good = {"author_name": " Ann <i> ", "author_email": "ann@example.com", "author_url": "ann.example/me", "content": "Nice\npost & all", "cf-turnstile-response": "tok"}

db.execute("UPDATE site SET comments_enabled = 0")
check("nothing when they are off", http_(SEND, good, SAME)[0] == 404 and "cf-turnstile" not in http_(POST)[1])
db.execute("UPDATE site SET comments_enabled = 1")
body = http_(POST)[1]
check("the form is there", '<input type="text" name="author_name" maxlength="255" class="comment-field" required id="id_author_name">' in body and 'data-sitekey="site-key"' in body and "turnstile-secret" not in body and "akismet-key" not in body, body[-6000:])
answers[TURNSTILE] = json.dumps({"success": False}).encode()
answers[AKISMET] = b"false", {"X-akismet-guid": "guid-1"}
check("from another site", http_(SEND, good, {"Sec-Fetch-Site": "cross-site"})[0] == 403)
status, body, _ = http_(SEND, {"author_name": "", "author_email": "x", "author_url": "javascript:alert(1)", "content": '"><b>kept'}, SAME)
check("what is wrong is said", status == 200 and body.count("This field is required.") == 1 and "Enter a valid email address." in body and "Enter a valid URL." in body and "&gt;&lt;b&gt;kept</textarea>" in body, body[-6000:])
check("without Turnstile", "Please complete the Turnstile challenge." in http_(SEND, {**good, "cf-turnstile-response": ""}, SAME)[1])
check("when Turnstile says no", "Turnstile verification failed." in http_(SEND, good, SAME)[1] and not one("SELECT 1 FROM comments WHERE author_name LIKE 'Ann%'"))
answers[TURNSTILE] = json.dumps({"success": True}).encode()
status, _, headers = http_(SEND, good, SAME)
check("a comment is taken", status == 302 and headers["Location"] == POST + "#comments", (status, _))
c = one("SELECT * FROM comments WHERE author_name = 'Ann <i>'")
check("and waits", c and c["status"] == "pending" and c["author_url"] == "http://ann.example/me" and c["content"] == "Nice\npost & all" and c["akismet_classification"] == "ham" and c["akismet_submit_hash"] == "guid-1" and c["user_agent"] == "Checker/1", c)
asked = [f for p, f in got if p == AKISMET][-1]
check("Akismet was told what it needs", asked["comment_author"] == "Ann <i>" and asked["permalink"] == BASE + POST and asked["blog"] == BASE + "/" and asked["referrer"] == BASE + POST, asked)
said = {"Cookie": headers["Set-Cookie"].split(";")[0]}
status, body, headers = http_(POST, headers=said)
check("thanks, once", "awaiting moderation" in body and "Max-Age=0" in headers["Set-Cookie"] and "Ann &lt;i&gt;" not in body)
answers[AKISMET] = b"true", {"X-akismet-pro-tip": "discard"}
http_(SEND, {**good, "author_name": "Spam"}, SAME)
c = one("SELECT * FROM comments WHERE author_name = 'Spam'")
check("spam is put aside", c["status"] == "spam" and c["akismet_classification"] == "discard", c)
answers[AKISMET] = b"invalid", {}
http_(SEND, {**good, "author_name": "Badkey"}, SAME)
check("a wrong key isn't a verdict", one("SELECT * FROM comments WHERE author_name = 'Badkey'")["akismet_classification"] == "error")
check("no comments on drafts", http_("/blog/post/a-draft/comment/", good, SAME)[0] == 404)
check("only the owner can delete", http_(POST + "delete/", {}, SAME)[0] == 401)
headers = http_("/admin/login/", {"key": "local-owner-key"}, SAME)[2]
owner = {**SAME, "Cookie": headers["Set-Cookie"].split(";")[0]}
check("a post", http_("/blog/post/an-older-one/delete/", {}, owner)[0] == 302 and http_("/blog/post/an-older-one/")[0] == 404)
done()
