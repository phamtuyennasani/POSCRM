// Minh họa quán ăn, dùng trực tiếp khi máy bán hàng không có Internet.
export function Cafe() {
  return (
    <svg
      viewBox="0 0 720 760"
      className="absolute inset-0 size-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="night" x2="0" y2="1">
          <stop stopColor="#0c302b" />
          <stop offset="1" stopColor="#246555" />
        </linearGradient>
        <linearGradient id="light" x2="0" y2="1">
          <stop stopColor="#de904c" />
          <stop offset="1" stopColor="#fae5a7" />
        </linearGradient>
        <radialGradient id="haze">
          <stop stopColor="#97bb87" stopOpacity=".38" />
          <stop offset="1" stopColor="#609b7d" stopOpacity="0" />
        </radialGradient>
        <pattern id="wall" width="30" height="18" patternUnits="userSpaceOnUse">
          <path d="M0 0h30M0 9h30M5 0v9m15 0v9" fill="none" stroke="#134235" strokeOpacity=".15" />
        </pattern>
        <g id="lamp">
          <path d="M0 0v48" stroke="#573f28" strokeWidth="2" />
          <circle cy="54" r="7" fill="#fff6ca" />
          <path d="M-21 53Q0 26 21 53Z" fill="#2b5443" />
          <path d="M-21 54h42" stroke="#774e2c" strokeWidth="3" />
        </g>
        <g id="plant">
          {[-65, -37, -14, 15, 44, 69].map((a, i) => (
            <path
              key={a}
              transform={`rotate(${a}) scale(1 ${i % 3 === 1 ? 1 : 0.78})`}
              d="M0 0Q-31-62 2-92Q24-47 0 0"
              fill={["#2e7050", "#488657", "#8fa85e"][i % 3]}
            />
          ))}
          <path d="M-28-8h56l-8 54h-40Z" fill="#b76139" />
          <path d="M-4-8h32l-8 54H4Z" fill="#d68b4b" />
          <rect x="-32" y="-12" width="64" height="10" rx="3" fill="#e2a958" />
        </g>
        <g
          id="chair"
          fill="none"
          stroke="#c88248"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M-18 0l7-45h33l6 45M23-44l-4-37q-2-13-15-13h-10q-14 0-12 15l6 34M-14-66h33M-12-39h36" />
        </g>
        <g id="table">
          <use href="#chair" x="-65" />
          <use href="#chair" transform="translate(65 0) scale(-1 1)" />
          <path d="M0-66V0m-23 0h46" stroke="#af7647" strokeWidth="6" strokeLinecap="round" />
          <rect x="-53" y="-71" width="106" height="8" rx="3" fill="#ebba72" />
          <path
            d="M-19-85h20q0 16-10 14t-10-14M0-82q12-3 2 6h-5"
            fill="#ffefc2"
            stroke="#ffefc2"
            strokeWidth="2"
          />
          <path
            d="M-9-93q6-5 0-10t0-12"
            fill="none"
            stroke="#fff3cf"
            strokeWidth="2"
            opacity=".8"
          />
        </g>
        <g id="window">
          <rect width="134" height="169" fill="url(#light)" />
          <use href="#lamp" x="67" />
          <path
            d="M0 152v-30h12v-16h5v16h5v13h25v-10h6v10h20v-14h4v14h28v-25h9v18h20v41H0"
            fill="#b77040"
            opacity=".62"
          />
          <path d="M0 154h134M0 90h134M34 0v169M100 0v169" stroke="#374932" strokeWidth="4" />
          <path d="M0 0h134v169H0Z" fill="none" stroke="#123c32" strokeWidth="9" />
          <rect x="-8" y="168" width="150" height="9" rx="2" fill="#e9ae60" />
        </g>
      </defs>
      <rect x="-500" y="-500" width="1720" height="1760" fill="url(#night)" />
      <circle cx="370" cy="268" r="364" fill="url(#haze)" />
      <circle cx="389" cy="289" r="167" fill="#f7d890" />
      <path
        d="M-250 380H30v-98h63v44h42V222h76v88h60v65h189v-90h79v-43h65v88h37v-83h95v59h300v370H-250Z"
        fill="#245548"
      />
      <path d="M-280 398H18v-55h78v65h65v90h438V334h64v28h74v-65h260v343H-280Z" fill="#153f36" />
      {[86, 592].map((x, i) => (
        <path
          key={x}
          d={`M${x} ${255 - (i % 3) * 29}h-46a12 12 0 0 1 21-8 17 17 0 0 1 31-4q19-4 20 12Z`}
          fill="#a8c6a1"
          opacity=".18"
        />
      ))}
      {[
        [173, 124],
        [300, 65],
        [538, 121],
        [605, 183],
        [110, 191],
        [472, 75],
        [75, 77],
      ].map(([x, y], i) => (
        <path
          key={x}
          transform={`translate(${x} ${y}) scale(${i % 2 === 0 ? 0.72 : 1})`}
          d="M0-10Q1 0 8 0Q0 1 0 10Q-1 0-8 0Q0-1 0-10"
          fill="#f0ce88"
        />
      ))}
      <path d="M-420 579H1120v650H-420Z" fill="#0e332d" />
      <ellipse cx="355" cy="623" rx="320" ry="36" fill="#092a24" />
      <rect x="96" y="259" width="528" height="332" rx="4" fill="#34725d" />
      <rect x="96" y="259" width="528" height="332" fill="url(#wall)" />
      <rect x="82" y="249" width="556" height="12" rx="3" fill="#dca664" />
      <rect x="91" y="261" width="538" height="70" fill="#103c33" />
      <rect
        x="99"
        y="267"
        width="522"
        height="54"
        rx="2"
        fill="none"
        stroke="#c9a566"
        strokeWidth="1.5"
      />
      <path d="M174 294h78m212 0h78" stroke="#c9a566" strokeWidth="2" />
      <text
        x="360"
        y="306"
        fill="#f5d895"
        textAnchor="middle"
        fontSize="34"
        fontWeight="700"
        letterSpacing="1"
      >
        PosCRM
      </text>
      <use href="#window" x="129" y="384" />
      <use href="#window" x="457" y="384" />
      <rect x="292" y="376" width="136" height="216" fill="#0c322a" />
      <path d="M306 567V446a54 54 0 0 1 108 0v121Z" fill="url(#light)" />
      <path d="M306 448h108M306 535h108M360 392v186" stroke="#113c30" strokeWidth="7" />
      <path d="M347 495v18m26-18v18" stroke="#825536" strokeWidth="5" strokeLinecap="round" />
      <path d="M96 375h528v26H96z" fill="#041b17" opacity=".22" />
      {Array.from({ length: 17 }, (_, i) => (
        <g key={i}>
          <path
            d={`M${96 + (528 * i) / 17} 327h31.4L${71 + 34 * (i + 1)} 378h-34.5Z`}
            fill={i % 2 ? "#fce5ae" : "#c4653e"}
          />
          <path
            d={`M${71 + 34 * i} 377h34v6a17 17 0 0 1-34 0Z`}
            fill={i % 2 ? "#e5ba79" : "#a94630"}
          />
        </g>
      ))}
      <path d="M280 592h160m-171 11h182m-194 11h206" stroke="#6a9272" strokeWidth="9" />
      <use href="#table" x="196" y="630" />
      <use href="#table" x="522" y="630" />
      <use href="#plant" x="91" y="559" />
      <use href="#plant" x="629" y="559" />
      <path
        d="M142 671h94m50 28h119m95-37h54M380 645h33m-90 29h56"
        stroke="#3a6c57"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}
