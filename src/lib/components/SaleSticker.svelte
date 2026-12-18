<script>
  // Die-cut "SALE!" sticker slapped onto the top-left corner of its parent.
  // The parent needs position: relative (or absolute).
  let { size = 'md' } = $props();
</script>

<div class="sale-sticker size-{size}" role="img" aria-label="On sale">
  <span class="sale-text">SALE!</span>
</div>

<style>
  .sale-sticker {
    position: absolute;
    top: -16px;
    left: -18px;
    z-index: 5;
    pointer-events: none;
    transform: rotate(-14deg);
    background: var(--pink);
    border: 3px solid #fff;
    border-radius: 14px;
    box-shadow:
      0 0 0 2.5px var(--ink),
      3px 5px 0 rgba(42, 34, 56, 0.22),
      0 10px 18px -6px rgba(42, 34, 56, 0.35);
    overflow: hidden;
    animation: slap 0.45s cubic-bezier(.34, 1.56, .64, 1) both;
  }

  /* Glossy sheen across the top, like vinyl catching the light */
  .sale-sticker::before {
    content: '';
    position: absolute;
    inset: 0 0 50% 0;
    background: linear-gradient(180deg, rgba(255,255,255,0.35), rgba(255,255,255,0));
    pointer-events: none;
  }

  /* Peeled-up corner */
  .sale-sticker::after {
    content: '';
    position: absolute;
    right: 0;
    bottom: 0;
    width: 14px;
    height: 14px;
    background: linear-gradient(135deg, var(--pink) 0 50%, #fff 50% 100%);
    border-top-left-radius: 6px;
    box-shadow: -1px -1px 2px rgba(42, 34, 56, 0.25);
  }

  .sale-text {
    position: relative;
    display: block;
    font-family: 'Bagel Fat One', sans-serif;
    color: #fff;
    letter-spacing: 0.5px;
    line-height: 1;
    text-shadow: 2px 2px 0 var(--ink);
    -webkit-text-stroke: 1px var(--ink);
  }

  .size-md .sale-text { font-size: 22px; padding: 9px 16px 10px; }
  .size-lg { top: -20px; left: 10px; }

  /* Phones have little side gutter — keep the corner sticker on-screen */
  @media (max-width: 600px) {
    .size-md { left: -8px; }
  }
  .size-lg .sale-text { font-size: 30px; padding: 12px 22px 13px; }

  @keyframes slap {
    from { transform: rotate(-30deg) scale(1.4); opacity: 0; }
    to   { transform: rotate(-14deg) scale(1);   opacity: 1; }
  }

  @media (prefers-reduced-motion: reduce) {
    .sale-sticker { animation: none; }
  }
</style>
