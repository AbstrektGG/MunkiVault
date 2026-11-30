// The MunkiVault mark. Inline so its colours follow the theme: --mv-logo-ink is the vault body,
// --mv-logo-paper the open interior. The same artwork is the favicon (src/app/icon.svg).
export function Logo({ size = 28, title = "MunkiVault" }: { size?: number; title?: string }) {
  const ink = { fill: "var(--mv-logo-ink)" };
  const paper = { fill: "var(--mv-logo-paper)" };
  return (
    <svg viewBox="100 120 860 760" width={size} height={size * (760 / 860)} role="img" aria-label={title} className="logo"
      style={{ fillRule: "evenodd", clipRule: "evenodd", strokeLinejoin: "round", strokeLinecap: "round" }}>
      <rect x="220" y="770" width="110" height="70" rx="22" style={ink} />
      <rect x="590" y="770" width="110" height="70" rx="22" style={ink} />
      <path d="M240,170L680,170C730,170 770,210 770,260L770,700C770,750 730,790 680,790L240,790C190,790 150,750 150,700L150,260C150,210 190,170 240,170ZM270,240C242,240 220,262 220,290L220,670C220,698 242,720 270,720L650,720C678,720 700,698 700,670L700,290C700,262 678,240 650,240Z" style={ink} />
      <path d="M270,240L650,240C678,240 700,262 700,290L700,670C700,698 678,720 650,720L270,720C242,720 220,698 220,670L220,290C220,262 242,240 270,240Z" style={paper} />
      <circle cx="735" cy="330" r="13" style={paper} />
      <circle cx="735" cy="480" r="13" style={paper} />
      <circle cx="735" cy="630" r="13" style={paper} />
      <rect x="255" y="572" width="410" height="48" rx="24" style={{ fill: "#33ad70" }} />
      <path d="M292,372C300,540 470,628 640,520C612,524 586,522 560,516C470,498 392,450 350,368Z" style={{ fill: "#f7c948", stroke: "var(--mv-logo-ink)", strokeWidth: 24 }} />
      <path d="M330,410C360,490 430,535 515,548" style={{ fill: "none", stroke: "#ffffff", strokeWidth: 16, opacity: 0.85 }} />
      <path d="M296,376L286,318C285,306 293,298 305,298L330,298C342,298 349,307 347,318L345,372Z" style={ink} />
      <circle cx="640" cy="520" r="18" style={ink} />
      <rect x="752" y="275" width="62" height="46" rx="14" style={ink} />
      <rect x="752" y="640" width="62" height="46" rx="14" style={ink} />
      <path d="M800,200L905,250C925,260 935,276 935,298L935,662C935,684 925,700 905,710L800,760C786,767 775,760 775,744L775,216C775,200 786,193 800,200Z" style={ink} />
      <path d="M815,262L882,292C892,297 897,305 897,316L897,644C897,655 892,663 882,668L815,698C808,701 803,698 803,690L803,270C803,262 808,259 815,262Z" style={paper} />
      <ellipse cx="850" cy="480" rx="44" ry="118" style={{ fill: "#eb5051" }} />
      <path d="M850,385L850,575M818,425L882,535M818,535L882,425" style={{ fill: "none", stroke: "#ffffff", strokeWidth: 16 }} />
      <ellipse cx="850" cy="480" rx="18" ry="40" style={ink} />
    </svg>
  );
}
