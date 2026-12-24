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
