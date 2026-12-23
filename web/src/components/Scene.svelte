<!-- Original illustration: a train crossing a viaduct under an Indian skyline.
     Only the sun and the train carry colour; the rest is three pale navy tints. -->
<div class="scene-art" aria-hidden="true">
  <svg viewBox="0 0 1440 330" preserveAspectRatio="xMidYMax slice">
    <circle cx="1130" cy="92" r="58" fill="#ffc813" />
    <g fill="#e9ebf2">
      <path d="M150 74h120a24 24 0 0 0-30-22 34 34 0 0 0-62-4 26 26 0 0 0-28 26Z" />
      <path d="M850 52h96a20 20 0 0 0-25-18 28 28 0 0 0-50-2 20 20 0 0 0-21 20Z" />
    </g>
    <path fill="#e9ebf2" d="M0 232 130 120l96 80 120-112 150 138 130-86 150 92 170-132 150 124 110-70 130 76 104-62v162H0Z" />

    <!-- skyline -->
    <g>
      <!-- gateway arch -->
      <path fill="#cdd2e3" d="M70 250V130h16v-14h88v14h16v120h-36v-62a24 24 0 0 0-48 0v62Z" />
      <path fill="#aab2cf" d="M84 140h92v10H84Zm20-34h52v10h-52Z" />
      <!-- temple towers -->
      <path fill="#cdd2e3" d="M250 250v-70l34-72 34 72v70Z" />
      <path fill="#aab2cf" d="M318 250v-48l24-50 24 50v48Z" />
      <path fill="#aab2cf" d="M281 108l3-18 3 18Zm58 44 3-16 3 16Z" />
      <!-- four minarets -->
      <g fill="#cdd2e3">
        <path d="M470 250V112h16v138Zm104 0V112h16v138Zm-88-92h88v92h-24v-34a20 20 0 0 0-40 0v34h-24Z" />
      </g>
      <path fill="#aab2cf" d="M466 112a12 14 0 0 1 24 0Zm104 0a12 14 0 0 1 24 0ZM498 170h12v18h-12Zm26 0h12v18h-12Zm26 0h12v18h-12Z" />
      <!-- domed terminus -->
      <path fill="#cdd2e3" d="M780 250v-86h60v-22h120v22h60v86Z" />
      <path fill="#aab2cf" d="M866 142a34 40 0 0 1 68 0Z" />
      <path fill="#aab2cf" d="M897 104h6V84h-6Z" />
      <circle cx="900" cy="158" r="11" fill="#fff" />
      <path stroke="#aab2cf" stroke-width="2.5" fill="none" d="M900 151v7h6" />
      {#each [796, 820, 958, 982] as x}<path fill="#e9ebf2" d="M{x} 210v-18a9 9 0 0 1 18 0v18Z" />{/each}
      {#each [846, 876, 906, 936] as x}<path fill="#e9ebf2" d="M{x} 222v-24a9 9 0 0 1 18 0v24Z" />{/each}
      <!-- cantilever bridge -->
      <g stroke="#aab2cf" stroke-width="6" fill="none">
        <path d="M1170 250V112l60 60 62 46 62-46 60-60v138M1170 172h244M1230 172v78M1354 172v78M1170 250l60-78 62 46 62-46 60 78" />
      </g>
    </g>

    <!-- trees -->
    {#each [30, 222, 410, 640, 700, 1066, 1120] as x, i}
      <g>
        <rect x={x - 3} y="218" width="6" height="34" fill="#aab2cf" />
        <circle cx={x} cy="210" r={i % 2 ? 19 : 25} fill={i % 2 ? "#aab2cf" : "#cdd2e3"} />
      </g>
    {/each}

    <!-- viaduct -->
    <rect y="262" width="1440" height="68" fill="#aab2cf" />
    {#each Array(19) as _, i}<path fill="#cdd2e3" d="M{i * 80 + 14} 330v-26a26 26 0 0 1 52 0v26Z" />{/each}
    <rect y="252" width="1440" height="12" fill="#141a46" />

    <!-- train -->
    <g class="train">
      {#each Array(5) as _, i}
        <g transform="translate({i * 126} 0)">
          <rect x="0" y="204" width="122" height="42" rx="7" fill="#fff" stroke="#141a46" stroke-width="3" />
          <rect x="2" y="233" width="118" height="7" fill="#2438c9" />
          {#each Array(5) as _, w}<rect x={10 + w * 22} y="213" width="15" height="14" rx="3" fill="#141a46" />{/each}
          <circle cx="24" cy="248" r="6" fill="#141a46" /><circle cx="98" cy="248" r="6" fill="#141a46" />
        </g>
      {/each}
      <g transform="translate(630 0)">
        <path d="M0 204h62c34 0 64 22 76 34 4 5 1 8-5 8H0Z" fill="#fff" stroke="#141a46" stroke-width="3" />
        <path d="M62 211c22 1 40 12 52 22H62Z" fill="#141a46" />
        <path d="M2 233h130l5 7H2Z" fill="#2438c9" />
        {#each [10, 32] as x}<rect {x} y="213" width="15" height="14" rx="3" fill="#141a46" />{/each}
        <circle cx="24" cy="248" r="6" fill="#141a46" /><circle cx="98" cy="248" r="6" fill="#141a46" />
      </g>
    </g>
  </svg>
</div>
