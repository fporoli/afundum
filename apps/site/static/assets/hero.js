// The home page's hero picture follows the module tiles under it: hovering or focusing a tile shows that
// module's screen (and its phone, when it has one). A click still goes to the module's page.
(() => {
  const showcase = document.querySelector('[data-showcase]');
  if (!showcase) return;
  const tiles = [...document.querySelectorAll('[data-shot]')];
  const has = (id) => !!showcase.querySelector(`.sc-screens img[data-id="${id}"]`);
  const show = (id) => {
    if (!has(id)) return;
    for (const img of showcase.querySelectorAll('img[data-id]')) img.classList.toggle('on', img.dataset.id === id);
    showcase.classList.toggle('has-phone', !!showcase.querySelector(`.sc-phone img[data-id="${id}"]`));
    for (const t of tiles) t.classList.toggle('active', t.dataset.shot === id);
  };
  for (const t of tiles) {
    t.addEventListener('mouseenter', () => show(t.dataset.shot));
    t.addEventListener('focus', () => show(t.dataset.shot));
  }
  show('time');
})();
