import '@hotwired/turbo'
declare global {
  interface Window {
    lab?: boolean
  }
}
if (!window.lab) {
  window.lab = true
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest('[data-city]')
    if (!btn) return
    const city = btn.getAttribute('data-city')!
    history.replaceState(history.state, '', location.pathname + '?city=' + encodeURIComponent(city))
    for (const b of document.querySelectorAll('[data-city]')) b.classList.toggle('chosen', b === btn)
    for (const c of document.querySelectorAll('.card'))
      if (city && c.querySelector('.place')?.textContent !== city) c.remove()
  })
}
