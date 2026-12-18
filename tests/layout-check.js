// Dijalankan DI DALAM halaman taskpane.html (lewat page.evaluate / execute_script).
// Mengembalikan daftar masalah tata letak; kosong = rapi.
(function () {
  const R = (el) => el.getBoundingClientRect();
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const problems = [];
  const W = document.documentElement.clientWidth;
  const content = document.querySelector(".content");
  const pill = document.querySelector(".frail .fpill");
  const main = [...document.querySelectorAll("main.panel")].find((m) => !m.classList.contains("hidden"));
  const cr = R(content), pr = R(pill);
  // 1. rel ikon tidak menimpa pita biru (saat di posisi atas) maupun scrollbar
  const band = document.querySelector(".band");
  if (content.scrollTop === 0 && pr.top < R(band).bottom - 0.5) problems.push(`rel menimpa pita biru (${Math.round(pr.top)} < ${Math.round(R(band).bottom)})`);
  if (pr.right > cr.left + content.clientWidth + 0.5) problems.push("rel menimpa scrollbar");
  // pita biru selebar area isi
  if (R(band).right < cr.left + content.clientWidth - 0.5) problems.push("pita biru tidak selebar panel");
  // 2. kartu tidak masuk ke kolom rel
  main.querySelectorAll(".k").forEach((k) => { if (vis(k) && R(k).right > pr.left - 0.5) problems.push(`kartu ${k.id || k.className} masuk ke kolom rel`); });
  // 3. kontrol di dalam kartu tidak meluber keluar kartu
  main.querySelectorAll(".k").forEach((k) => {
    if (!vis(k)) return; const kr = R(k);
    k.querySelectorAll("button, select, .seg, input").forEach((c) => {
      if (!vis(c) || c.closest(".symtabs, #eqLibrary, .preview")) return;
      if (R(c).right > kr.right + 0.5) problems.push(`${c.id || c.className || c.tagName} keluar dari kartu ${k.id || k.className}`);
    });
  });
  // 4. dok bawah tidak menutupi area gulir
  const dock = main.querySelector(".dock");
  if (vis(dock) && R(dock).top < cr.bottom - 0.5) problems.push(`dok menutupi isi (${Math.round(R(dock).top)} < ${Math.round(cr.bottom)})`);
  // 5. satu-satunya area gulir adalah .content
  const se = document.scrollingElement;
  if (se.scrollHeight > se.clientHeight + 1) problems.push("halaman (body) ikut bergulir");
  if (se.scrollWidth > W + 1) problems.push("ada gulir mendatar");
  if (content.scrollWidth > content.clientWidth + 1) problems.push("area isi bergulir mendatar");
  // 6. label "Sisipkan di" satu baris
  const lab = main.querySelector(".modecard > .ks");
  if (vis(lab) && R(lab).height > 20) problems.push(`label "${lab.textContent.trim()}" turun dua baris`);
  // 7. tombol pilihan tidak terpotong
  main.querySelectorAll(".seg button").forEach((b) => { if (vis(b) && b.scrollWidth > b.clientWidth + 1) problems.push(`tombol "${b.textContent.trim()}" terpotong`); });
  return problems;
})();
