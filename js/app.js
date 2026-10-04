const catalogPath = "data/services.json";
const refTag = "vp";

let allServices = [];
let currentQuery = "";

function shortLinkFor(id) {
  return new URL("go.html?id=" + encodeURIComponent(id), location.href).toString();
}

function fullLinkFor(service) {
  const sep = service.payUrl.includes("?") ? "&" : "?";
  return service.payUrl + sep
    + "ref=" + refTag
    + "&subid=" + encodeURIComponent(service.id);
}

function visibleServices() {
  if (!currentQuery) return allServices;
  const needle = currentQuery.toLowerCase();
  return allServices.filter((s) =>
    s.site.toLowerCase().includes(needle) ||
    s.category.toLowerCase().includes(needle)
  );
}

function iconCopy() {
  return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="square">' +
    '<rect x="9" y="9" width="11" height="11"/>' +
    '<path d="M5 15V5h10"/></svg>';
}

function iconCheck() {
  return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="2.4" stroke-linecap="square">' +
    '<path d="M5 12l5 5L20 7"/></svg>';
}

function makeLinkCell(url) {
  const cell = document.createElement("td");
  const wrapper = document.createElement("div");
  wrapper.className = "link-cell";

  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  link.className = "url";
  link.textContent = url.replace(/^https?:\/\//, "");

  const button = document.createElement("button");
  button.className = "icon-btn";
  button.type = "button";
  button.title = "Скопировать";
  button.innerHTML = iconCopy();
  button.addEventListener("click", () => copyToClipboard(url, button));

  wrapper.append(link, button);
  cell.append(wrapper);
  return cell;
}

function makeRow(service) {
  const row = document.createElement("tr");

  const category = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = "cat";
  badge.textContent = service.category;
  category.append(badge);

  const site = document.createElement("td");
  const name = document.createElement("div");
  name.className = "site-name";
  name.textContent = service.site;
  site.append(name);
  if (service.note) {
    const note = document.createElement("div");
    note.className = "site-note";
    note.textContent = service.note;
    site.append(note);
  }

  const shortCell = makeLinkCell(shortLinkFor(service.id));
  const fullCell = makeLinkCell(fullLinkFor(service));

  const commission = document.createElement("td");
  commission.className = "commission";
  commission.innerHTML = "<b>" + service.commission + "</b><small>%</small>";

  row.append(category, site, shortCell, fullCell, commission);
  return row;
}

function updateMeta(count) {
  const meta = document.getElementById("table-meta");
  if (meta) meta.textContent = "Показано " + count + " из " + allServices.length;

  const stat = document.getElementById("stat-count");
  if (stat) stat.textContent = allServices.length;
}

function drawTable() {
  const body = document.getElementById("services-body");
  body.replaceChildren();

  const list = visibleServices();
  updateMeta(list.length);

  if (list.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "empty";
    cell.textContent = "Ничего не нашлось.";
    row.append(cell);
    body.append(row);
    return;
  }

  for (const service of list) body.append(makeRow(service));
}

async function copyToClipboard(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    const scratch = document.createElement("textarea");
    scratch.value = text;
    document.body.append(scratch);
    scratch.select();
    document.execCommand("copy");
    scratch.remove();
  }

  button.innerHTML = iconCheck();
  button.classList.add("done");
  setTimeout(() => {
    button.innerHTML = iconCopy();
    button.classList.remove("done");
  }, 1200);
}

async function loadCatalog() {
  const response = await fetch(catalogPath, { cache: "no-cache" });
  if (!response.ok) throw new Error("Не удалось загрузить каталог");
  return response.json();
}

document.addEventListener("DOMContentLoaded", async () => {
  const searchInput = document.getElementById("search");

  try {
    allServices = await loadCatalog();
  } catch (err) {
    document.getElementById("services-body").innerHTML =
      '<tr><td colspan="5" class="empty">Ошибка загрузки каталога.</td></tr>';
    return;
  }

  drawTable();

  searchInput.addEventListener("input", (event) => {
    currentQuery = event.target.value.trim();
    drawTable();
  });
});