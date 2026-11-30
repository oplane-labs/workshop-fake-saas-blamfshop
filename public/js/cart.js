(() => {
  const count = document.getElementById('cart-count');

  const tip = (form, text) => {
    form.querySelector('.tip')?.remove();
    const el = document.createElement('span');
    el.className = 'tip';
    el.setAttribute('role', 'status');
    el.textContent = text;
    el.addEventListener('animationend', () => el.remove());
    form.append(el);
  };

  for (const form of document.querySelectorAll('form.add-form')) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } }).catch(() => null);
      if (!res?.ok) return tip(form, res ? await res.text() : 'Could not reach the shop. Try again.');
      count.textContent = String((await res.json()).count);
      count.hidden = false;
      tip(form, 'Added to shopping cart');
    });
  }
})();
