import { useId } from 'react';

// A small vector entrance stays available while the graphics chunks load.
// Its motion is atmospheric, rather than an invented download percentage.
export default function TunnelLoader({ status, copy }) {
  const id = useId().replace(/:/g, '');
  return <div className="tunnel-loading" data-state={status} aria-hidden={status === 'ready' ? true : undefined}>
    <div className="tunnel-loader-art" aria-hidden="true">
      <svg viewBox="0 0 400 400" fill="none" focusable="false">
        <defs>
          <linearGradient id={`${id}-edge`} x1="70" y1="70" x2="330" y2="330" gradientUnits="userSpaceOnUse">
            <stop stopColor="#baf8ee" /><stop offset=".3" stopColor="#315c6a" /><stop offset=".55" stopColor="#10232f" /><stop offset=".8" stopColor="#b2a1dd" /><stop offset="1" stopColor="#80e4df" />
          </linearGradient>
          <linearGradient id={`${id}-core`} x1="154" y1="151" x2="248" y2="243" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f0fff9" /><stop offset=".3" stopColor="#8ececf" /><stop offset=".53" stopColor="#284855" /><stop offset=".75" stopColor="#c3b2de" /><stop offset="1" stopColor="#4b8d99" />
          </linearGradient>
          <radialGradient id={`${id}-halo`}>
            <stop stopColor="#74dacc" stopOpacity=".2" /><stop offset="1" stopColor="#74dacc" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="200" cy="200" r="195" fill={`url(#${id}-halo)`} />
        {[166, 138, 110].map((radius, index) => <g className={`tunnel-loader-ring tunnel-loader-ring-${index}`} key={radius}>
          <circle cx="200" cy="200" r={radius} stroke={`url(#${id}-edge)`} strokeWidth={index === 0 ? 2 : 1.5} opacity={.6 - index * .12} />
          <circle className="tunnel-loader-trace" cx="200" cy="200" r={radius} stroke={index === 1 ? '#c5b1ea' : '#bbfff0'} strokeWidth="2" strokeLinecap="round" strokeDasharray={`${radius * .42} ${radius * 5.87}`} />
        </g>)}
        <g className="tunnel-loader-core">
          <path d="M200 169C160 126 126 188 172 212L214 233C259 257 278 201 238 183L190 160C150 142 134 197 174 217L208 234" stroke="#09141c" strokeWidth="19" strokeLinecap="round" />
          <path d="M200 169C160 126 126 188 172 212L214 233C259 257 278 201 238 183L190 160C150 142 134 197 174 217L208 234" stroke={`url(#${id}-core)`} strokeWidth="12" strokeLinecap="round" />
          <path d="M194 165C166 139 147 166 153 184M224 229C250 238 259 215 250 201" stroke="#e0fff5" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round" />
        </g>
      </svg>
    </div>
    <p className="tunnel-loader-label" role={status === 'ready' ? undefined : 'status'}>{status === 'error' ? copy.fallback : copy.loading}</p>
  </div>;
}
