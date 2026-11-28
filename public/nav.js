(async function () {
  try {
    const res = await fetch('/api/me');
    if (!res.ok) return;
    const me = await res.json();

    const LINKS = {
      salesman: [['My orders', '/salesman.html']],
      admin: [['Dashboard', '/owner.html'], ['Orders', '/admin.html'], ['Stock', '/stock.html'], ['Reports', '/reports.html'], ['Masters', '/masters.html']],
      production: [['Production', '/production.html'], ['Stock', '/stock.html']],
      accountant: [['Dashboard', '/owner.html'], ['Stock', '/stock.html'], ['Reports', '/reports.html'], ['Masters', '/masters.html']],
      owner: [['Dashboard', '/owner.html'], ['Stock', '/stock.html'], ['Reports', '/reports.html'], ['Masters', '/masters.html']],
    };

    const nav = document.createElement('div');
    nav.className = 'appnav';

    const brand = document.createElement('span');
    brand.className = 'brand';
    brand.textContent = 'Order-to-Audit';
    nav.appendChild(brand);

    (LINKS[me.role] || []).forEach(([label, href]) => {
      const a = document.createElement('a');
      a.textContent = label;
      a.href = href;
      if (location.pathname === href) a.className = 'active';
      nav.appendChild(a);
    });

    const spacer = document.createElement('span');
    spacer.className = 'spacer';
    nav.appendChild(spacer);

    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = me.name + ' (' + me.role + ')';
    nav.appendChild(who);

    const out = document.createElement('button');
    out.textContent = 'Logout';
    out.addEventListener('click', async () => {
      await fetch('/api/logout', { method: 'POST' });
      location.href = '/';
    });
    nav.appendChild(out);

    document.body.insertBefore(nav, document.body.firstChild);
  } catch (e) {
    /* menu optional */
  }
})();