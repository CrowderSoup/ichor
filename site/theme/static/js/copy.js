// A button that copies what a box of code says.
function addCopy(box, text) {
	if (!navigator.clipboard) return;
	const copy = Object.assign(document.createElement("button"), { type: "button", className: "copy", textContent: "Copy" });
	copy.addEventListener("click", async () => {
		await navigator.clipboard.writeText(text);
		copy.textContent = "Copied";
		setTimeout(() => { copy.textContent = "Copy"; }, 1500);
	});
	box.append(copy);
}
for (const box of document.querySelectorAll("[data-code]")) addCopy(box, box.querySelector("code").textContent.trim());
for (const pre of document.querySelectorAll(".e-content:not([data-prose]) pre")) {
	const box = Object.assign(document.createElement("div"), { className: "code" });
	pre.replaceWith(box);
	box.append(pre);
	addCopy(box, pre.textContent.trim());
}
