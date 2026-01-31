// Gauge helpers
// Uses Viz.gaugeSVG

const Gauge = (() => {
  function render(container, prob) {
    container.innerHTML = Viz.gaugeSVG(prob);
  }
  return { render };
})();
