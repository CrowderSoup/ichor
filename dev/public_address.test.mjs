import assert from "node:assert";
import test from "node:test";
import { isPublic } from "../host/public_address.js";

test("public addresses pass", () => {
	for (const u of ["https://example.com/", "http://example.com:8080/a", "https://1.1.1.1/", "https://[2606:4700::1111]/", "https://172.15.0.1/", "https://xn--caf-dma.example/"]) assert(isPublic(new URL(u)), u);
});

test("private ones, however they are written, don't", () => {
	const no = [
		"ftp://example.com/", "file:///etc/passwd", "https://user:pw@example.com/", "http://localhost/", "http://localhost./", "http://a.localhost/", "http://router/", "http://db.internal/",
		"http://127.0.0.1/", "http://127.1/", "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://0.0.0.0/", "http://10.1.2.3/", "http://172.16.0.1/", "http://192.168.1.1/",
		"http://169.254.169.254/latest", "http://100.64.0.1/", "http://198.18.0.1/", "http://224.0.0.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fe80::1]/", "http://[fd00::1]/",
		"http://[2002:7f00:1::]/", "http://[64:ff9b::7f00:1]/", "http://[2001:db8::1]/", "http://[2001::1]/",
	];
	for (const u of no) assert(!isPublic(new URL(u)), u);
});
