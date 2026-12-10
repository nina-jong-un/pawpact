// Original PawPact mascots, drawn as inline SVG: Miso the cat and Biscuit the dog.
(function () {
  const COLORS = {
    peach: ['#ffc6ae', '#f2a283'],
    butter: ['#ffe28f', '#e8be55'],
    mint: ['#b3e3cc', '#7cc3a2'],
    lilac: ['#d8caf7', '#ad97e6'],
    sky: ['#bcdcf4', '#86bbe2'],
    cocoa: ['#dcb594', '#b88a68'],
    cream: ['#fff0dc', '#e6c9a3'],
    grey: ['#dcd6d2', '#b2a8a2'],
  };
  const INK = '#4b3832';
  const BLUSH = '#ff9f8f';

  function eyes(mood, y) {
    if (mood === 'happy') {
      return `<path d="M31 ${y} q6 -7 12 0" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>
              <path d="M57 ${y} q6 -7 12 0" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>`;
    }
    if (mood === 'sleepy') {
      return `<path d="M31 ${y - 2} q6 5 12 0" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
              <path d="M57 ${y - 2} q6 5 12 0" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>`;
    }
    return `<circle cx="37" cy="${y - 2}" r="4.6" fill="${INK}"/><circle cx="38.6" cy="${y - 3.8}" r="1.5" fill="#fff"/>
            <circle cx="63" cy="${y - 2}" r="4.6" fill="${INK}"/><circle cx="64.6" cy="${y - 3.8}" r="1.5" fill="#fff"/>`;
  }

  function cat(color, mood) {
    const [base, dark] = COLORS[color] || COLORS.peach;
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-label="cat">
      <path d="M17 46 L22 10 Q24 6 28 9 L47 28 Z" fill="${base}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M83 46 L78 10 Q76 6 72 9 L53 28 Z" fill="${base}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M24 34 L26 17 L38 28 Z" fill="${BLUSH}" opacity=".55"/>
      <path d="M76 34 L74 17 L62 28 Z" fill="${BLUSH}" opacity=".55"/>
      <ellipse cx="50" cy="58" rx="38" ry="33" fill="${base}" stroke="${dark}" stroke-width="2"/>
      <path d="M43 27 q7 -5 14 0" fill="none" stroke="${dark}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M46 33 q4 -3 8 0" fill="none" stroke="${dark}" stroke-width="2.6" stroke-linecap="round"/>
      ${eyes(mood, 57)}
      <ellipse cx="27" cy="67" rx="6" ry="3.6" fill="${BLUSH}" opacity=".6"/>
      <ellipse cx="73" cy="67" rx="6" ry="3.6" fill="${BLUSH}" opacity=".6"/>
      <path d="M47 62 h6 l-3 3.4 z" fill="${BLUSH}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M44 67 q3 4 6 0 q3 4 6 0" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
      <g stroke="${dark}" stroke-width="1.8" stroke-linecap="round">
        <path d="M18 60 h-10"/><path d="M19 65 l-9 3"/><path d="M82 60 h10"/><path d="M81 65 l9 3"/>
      </g>
    </svg>`;
  }

  function dog(color, mood) {
    const [base, dark] = COLORS[color] || COLORS.cocoa;
    const tongue = mood === 'happy'
      ? `<path d="M46 74 q4 9 8 0 z" fill="#ff8f8f" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>` : '';
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-label="dog">
      <ellipse cx="50" cy="57" rx="34" ry="32" fill="${base}" stroke="${dark}" stroke-width="2"/>
      <ellipse cx="68" cy="44" rx="11" ry="9" fill="${dark}" opacity=".35"/>
      <ellipse cx="19" cy="50" rx="11" ry="23" fill="${dark}" transform="rotate(18 19 50)"/>
      <ellipse cx="81" cy="50" rx="11" ry="23" fill="${dark}" transform="rotate(-18 81 50)"/>
      ${eyes(mood, 54)}
      <ellipse cx="50" cy="70" rx="17" ry="13" fill="#fff8f0"/>
      <ellipse cx="50" cy="64" rx="6.5" ry="4.6" fill="${INK}"/>
      <ellipse cx="48" cy="62.6" rx="2" ry="1.2" fill="#fff" opacity=".8"/>
      <path d="M50 68.5 v4 M43 72 q7 6 14 0" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
      ${tongue}
      <ellipse cx="28" cy="66" rx="5.5" ry="3.4" fill="${BLUSH}" opacity=".55"/>
      <ellipse cx="72" cy="66" rx="5.5" ry="3.4" fill="${BLUSH}" opacity=".55"/>
    </svg>`;
  }

  function svg(kind, color, mood = 'normal') {
    return kind === 'dog' ? dog(color, mood) : cat(color, mood);
  }

  function avatar(user, size = '', mood = 'normal') {
    const [bg] = COLORS[user.avatar_color] || COLORS.peach;
    return `<span class="av ${size}" style="background:${bg}33">${svg(user.avatar_kind, user.avatar_color, mood)}</span>`;
  }

  const PAW = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">
    <ellipse cx="12" cy="16" rx="5.5" ry="4.5"/><circle cx="5.5" cy="10" r="2.4"/><circle cx="9.5" cy="6" r="2.4"/>
    <circle cx="14.5" cy="6" r="2.4"/><circle cx="18.5" cy="10" r="2.4"/></svg>`;

  window.Mascot = { svg, avatar, COLORS, PAW };
})();
