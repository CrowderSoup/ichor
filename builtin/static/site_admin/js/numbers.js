// Countries by their name instead of their code.
document.querySelectorAll("[data-country]").forEach((name) => {
  try {
    name.textContent = new Intl.DisplayNames(["en"], { type: "region" }).of(name.dataset.country);
  } catch {
    /* not a country code */
  }
});
