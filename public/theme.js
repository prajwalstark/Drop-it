// Runs before the page is drawn, so a saved choice never flashes the other mode first.
try { document.documentElement.dataset.theme = localStorage.getItem('theme') ?? '' } catch {} // storage can be blocked
