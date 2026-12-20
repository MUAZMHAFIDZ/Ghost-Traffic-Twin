// Native selects remain the form controls. A search dialog helps with longer lists.
export function enableSelectSearch(root) {
  const enhanced = new WeakMap();
  const dialog = document.createElement("dialog");
  dialog.className = "select-search-dialog";
  dialog.setAttribute("aria-label", "Find an option");
  dialog.innerHTML = `<label>Find an option <input type="search" placeholder="Search options…" autocomplete="off"></label>
    <div class="select-search-results" aria-live="polite"></div><button type="button" class="select-search-close">Cancel</button>`;
  document.body.append(dialog);
  const input = dialog.querySelector("input");
  const results = dialog.querySelector(".select-search-results");
  let activeSelect;

  function renderResults() {
    const query = input.value.trim().toLowerCase();
    const options = [...activeSelect.options].filter(option => !option.disabled && option.text.toLowerCase().includes(query));
    results.replaceChildren(...options.map(option => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option.text;
      if (option.selected) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => {
        const select = activeSelect;
        dialog.close();
        if (select.isConnected && !select.disabled && [...select.options].some(item => item.value === option.value && !item.disabled)) {
          select.value = option.value;
          select.dispatchEvent(new Event("input", { bubbles: true }));
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      return button;
    }));
    if (!options.length) results.textContent = "No matching options.";
  }

  input.addEventListener("input", renderResults);
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && results.querySelector("button")) {
      event.preventDefault();
      results.querySelector("button").click();
    }
  });
  dialog.querySelector(".select-search-close").addEventListener("click", () => dialog.close());

  function enhance(select) {
    if (enhanced.has(select)) {
      const button = enhanced.get(select);
      button.hidden = select.options.length < 6;
      button.disabled = select.disabled;
      return;
    }
    if (select.options.length < 6 || select.multiple) return;
    const wrapper = document.createElement("span");
    wrapper.className = "select-search-wrap";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "select-search-trigger";
    button.textContent = "Search";
    button.title = "Search dropdown options";
    button.disabled = select.disabled;
    enhanced.set(select, button);
    select.before(wrapper);
    wrapper.append(select, button);
    button.addEventListener("click", event => {
      event.preventDefault();
      if (select.disabled) return;
      activeSelect = select;
      input.value = "";
      renderResults();
      dialog.showModal();
      input.focus();
    });
  }

  for (const select of root.querySelectorAll("select")) enhance(select);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.target instanceof HTMLSelectElement) enhance(record.target);
      for (const node of record.addedNodes) {
        if (node instanceof HTMLSelectElement) enhance(node);
        else if (node instanceof Element) for (const select of node.querySelectorAll("select")) enhance(select);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
}
