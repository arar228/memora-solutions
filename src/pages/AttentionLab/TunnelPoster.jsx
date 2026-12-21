import { useId } from 'react';

// The route stays usable even when WebGL or a graphics download fails. This
// local vector composition needs no GPU context and follows the native scroll.
export default function TunnelPoster({ label }) {
  const id = useId().replace(/:/g, '');
  return <div className="tunnel-poster">
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-wall`} x1="120" y1="50" x2="860" y2="950" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8acbd5" /><stop offset=".4" stopColor="#1e4255" /><stop offset=".7" stopColor="#776592" /><stop offset="1" stopColor="#9bded9" />
        </linearGradient>
        <radialGradient id={`${id}-light`}><stop stopColor="#223e52" /><stop offset="1" stopColor="#020408" /></radialGradient>
      </defs>
      <rect width="1000" height="1000" fill={`url(#${id}-light)`} />
      <g className="tunnel-poster-depth" stroke={`url(#${id}-wall)`}>
        {Array.from({ length: 14 }, (_, index) => {
          const size = 940 * .79 ** index, offset = (1000 - size) / 2;
          return <rect key={index} x={offset} y={offset} width={size} height={size} rx={size * .045} strokeWidth={Math.max(1, size / 180)} opacity={.65 - index * .025} transform={`rotate(${index * 3} 500 500)`} />;
        })}
        {[80, 280, 720, 920].map(value => <path key={value} d={`M${value} 0L500 500L${1000 - value} 1000`} strokeOpacity=".28" />)}
      </g>
      <g stroke="#b9e8ed" strokeWidth="12" strokeLinecap="round">
        <ellipse cx="488" cy="490" rx="32" ry="52" transform="rotate(35 488 490)" />
        <ellipse cx="512" cy="510" rx="32" ry="52" transform="rotate(-35 512 510)" stroke="#adadd3" />
      </g>
    </svg>
    <p className="tunnel-poster-note" role="status">{label}</p>
  </div>;
}
