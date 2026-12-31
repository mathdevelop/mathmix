const steps = document.querySelectorAll('.steps button');
const preview = document.querySelector('.preview');
const image = preview.querySelector('img');
const viewer = document.querySelector('dialog');

function enlarge(event) {
  if (!viewer.showModal) return;
  event?.preventDefault();
  const large = viewer.querySelector('img');
  large.src = image.src;
  large.alt = image.alt;
  viewer.showModal();
}

for (const step of steps) {
  step.addEventListener('click', () => {
    for (const other of steps) other.setAttribute('aria-pressed', String(step === other));
    image.src = step.dataset.image;
    image.alt = step.dataset.alt;
    preview.href = image.src;
    preview.setAttribute('aria-label', 'Ampliar prévia: ' + step.textContent.slice(1));
    if (matchMedia('(max-width: 800px)').matches) enlarge();
  });
}
preview.addEventListener('click', enlarge);
viewer.addEventListener('click', event => {
  if (event.target === viewer) viewer.close();
});

const copy = document.querySelector('#copy-command');
if (navigator.clipboard?.writeText) {
  copy.hidden = false;
  let timer;
  copy.addEventListener('click', async () => {
    const label = copy.querySelector('span');
    const commands = document.querySelector('#commands');
    try {
      await navigator.clipboard.writeText(commands.textContent);
      label.textContent = 'Copiado!';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(commands);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      label.textContent = 'Copie a seleção';
    }
    clearTimeout(timer);
    timer = setTimeout(() => { label.textContent = 'Copiar'; }, 2400);
  });
}
