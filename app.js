const escapeMarketText = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const EXCHANGE_LABELS = {
  binance: "Binance",
  okx: "OKX",
  coinbase: "Coinbase",
  deribit: "Deribit",
  hyperliquid: "Hyperliquid",
};

// ---------------------------------------------------------------------------
// Currency and market data formatting
// ---------------------------------------------------------------------------

const fmtUsd = (n) => {
  if (n == null) return "—";

  const abs = Math.abs(n);

  if (abs >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";

  return "$" + n.toFixed(2);
};

const fmtPct = (n) =>
  n == null ? "—" : n.toFixed(1) + "%";

const fmtPrice = (n) => {
  if (n == null) return "—";

  if (n >= 1000) {
    return n.toLocaleString("en-US", {
      maximumFractionDigits: 2,
    });
  }

  if (n >= 1) return n.toFixed(2);

  return n.toPrecision(4);
};

const fmtChange = (n) => {
  if (n == null || Number.isNaN(n)) {
    return '<span class="v-muted">—</span>';
  }

  const cls = n >= 0 ? "up" : "down";
  const sign = n >= 0 ? "+" : "";

  return `<span class="${cls}">${sign}${n.toFixed(2)}%</span>`;
};

// ---------------------------------------------------------------------------
// Global dashboard state
// ---------------------------------------------------------------------------

let DATA = null;
let currentExchange = "all";

const LOCAL_PROXY_URL =
  "http://localhost:8899/binance-futures";

// ---------------------------------------------------------------------------
// Recalculate aggregate market statistics
// ---------------------------------------------------------------------------

function recomputeAggregate(section) {
  let total = 0,
    equity = 0,
    commodity = 0;

  let oiTotal = 0,
    oiEquity = 0,
    oiCommodity = 0;

  for (const ex of Object.keys(EXCHANGE_LABELS)) {
    const sec =
      DATA.exchanges[ex] &&
      DATA.exchanges[ex][section];

    if (!sec) continue;

    total += sec.total_volume_usd || 0;
    equity += sec.equity_volume_usd || 0;
    commodity += sec.commodity_volume_usd || 0;

    oiTotal += sec.total_oi_usd || 0;
    oiEquity += sec.equity_oi_usd || 0;
    oiCommodity += sec.commodity_oi_usd || 0;
  }

  DATA.aggregate[section] = {
    total_volume_usd: total,
    equity_volume_usd: equity,
    commodity_volume_usd: commodity,

    equity_pct: total
      ? Math.round((equity / total) * 10000) / 100
      : 0,

    commodity_pct: total
      ? Math.round((commodity / total) * 10000) / 100
      : 0,

    total_oi_usd: oiTotal,
    equity_oi_usd: oiEquity,
    commodity_oi_usd: oiCommodity,

    equity_oi_pct: oiTotal
      ? Math.round((oiEquity / oiTotal) * 10000) / 100
      : 0,

    commodity_oi_pct: oiTotal
      ? Math.round((oiCommodity / oiTotal) * 10000) / 100
      : 0,
  };
}

// ---------------------------------------------------------------------------
// Binance local futures data refresh
// ---------------------------------------------------------------------------

async function refreshBinanceFutures(statusEl) {
  statusEl.textContent =
    "Retrieving market data from the local service...";

  statusEl.className = "refresh-status";

  try {
    const res = await fetch(LOCAL_PROXY_URL, {
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(
        "Local service returned HTTP " + res.status
      );
    }

    const data = await res.json();

    DATA.exchanges.binance.futures = data;

    recomputeAggregate("futures");

    render();
  } catch (err) {
    statusEl.textContent =
      "Local service unavailable — please confirm that the backend proxy is running.";

    statusEl.className =
      "refresh-status refresh-error";

    statusEl.title = String(err);
  }
}

function binanceFuturesRefreshTile() {
  const div = document.createElement("div");

  div.className = "stat-tile";

  div.innerHTML = `
    <div class="stat-label">
      24h Futures Trading Volume
    </div>

    <div class="stat-value">—</div>

    <button class="refresh-btn" type="button">
      Refresh Futures Data (Local)
    </button>

    <div class="refresh-status"></div>
  `;

  const btn = div.querySelector(".refresh-btn");

  const statusEl =
    div.querySelector(".refresh-status");

  btn.addEventListener("click", () =>
    refreshBinanceFutures(statusEl)
  );

  return div;
}

// ---------------------------------------------------------------------------
// Load current and historical market data
// ---------------------------------------------------------------------------

let HISTORY = [];

async function load() {
  const res = await fetch("data/data.json", {
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(
      "Failed to retrieve market data: HTTP " +
        res.status
    );
  }

  DATA = await res.json();

  try {
    const histRes = await fetch(
      "data/history.jsonl",
      {
        cache: "no-store",
      }
    );

    if (histRes.ok) {
      const text = await histRes.text();

      HISTORY = text
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    }
  } catch (err) {
    console.warn(
      "Failed to load historical market data.",
      err
    );
  }

  render();
  window.RWAOverview?.mount(DATA, HISTORY);
  window.RWAMarketIntelligence?.mount(DATA);
  window.RWAInstitutional?.mount(DATA, HISTORY);
}

// ---------------------------------------------------------------------------
// Market statistics tiles
// ---------------------------------------------------------------------------

function statTile(label, section, keys = {}) {
  const {
    total = "total_volume_usd",
    equity = "equity_volume_usd",
    commodity = "commodity_volume_usd",
    equityPct = "equity_pct",
    commodityPct = "commodity_pct",
  } = keys;

  const tpl =
    document.getElementById("tpl-stat-tile");

  const node = tpl.content.cloneNode(true);

  node.querySelector(".stat-label").textContent =
    label;

  if (!section || !section[total]) {
    node.querySelector(".stat-value").textContent =
      "—";

    node.querySelector(".stat-meter").remove();

    return node;
  }

  node.querySelector(".stat-value").textContent =
    fmtUsd(section[total]);

  const eqPct = section[equityPct] || 0;
  const coPct = section[commodityPct] || 0;

  node.querySelector(".meter-equity").style.width =
    eqPct + "%";

  node.querySelector(
    ".meter-commodity"
  ).style.width = coPct + "%";

  node.querySelector(".v-equity").textContent =
    fmtUsd(section[equity]) +
    " (" +
    fmtPct(eqPct) +
    ")";

  node.querySelector(".v-commodity").textContent =
    fmtUsd(section[commodity]) +
    " (" +
    fmtPct(coPct) +
    ")";

  return node;
}

// ---------------------------------------------------------------------------
// Open interest data keys
// ---------------------------------------------------------------------------

const OI_KEYS = {
  total: "total_oi_usd",
  equity: "equity_oi_usd",
  commodity: "commodity_oi_usd",
  equityPct: "equity_oi_pct",
  commodityPct: "commodity_oi_pct",
};

// ---------------------------------------------------------------------------
// Market ranking tables
// ---------------------------------------------------------------------------

function rankingTable(rows, opts = {}) {
  const {
    showExchange = false,
    oi = false,
  } = opts;

  if (!rows || !rows.length) {
    const div = document.createElement("div");

    div.className = "empty-note";

    div.textContent = "No market data available.";

    return div;
  }

  const wrap = document.createElement("div");

  wrap.className = "table-wrap";

  const table = document.createElement("table");

  table.innerHTML = `
    <thead>
      <tr>
        <th>#</th>
        <th>Asset</th>

        ${
          showExchange
            ? "<th>Exchange</th>"
            : ""
        }

        <th>Price</th>

        <th>24h Change</th>

        ${
          oi
            ? "<th>Open Interest (OI)</th>"
            : ""
        }

        <th>24h Volume</th>
      </tr>
    </thead>

    <tbody></tbody>
  `;

  const tbody = table.querySelector("tbody");

  rows.forEach((r, i) => {
    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td class="rank-cell">
        ${i + 1}
      </td>

      <td>
        ${escapeMarketText(r.symbol)}
      </td>

      ${
        showExchange
          ? `<td>${
              EXCHANGE_LABELS[r.exchange] ||
              r.exchange
            }</td>`
          : ""
      }

      <td>
        ${fmtPrice(r.price)}
      </td>

      <td>
        ${fmtChange(r.change_pct)}
      </td>

      ${
        oi
          ? `<td>${fmtUsd(r.oi_usd)}</td>`
          : ""
      }

      <td>
        ${fmtUsd(r.volume_usd)}
      </td>
    `;

    tbody.appendChild(tr);
  });

  wrap.appendChild(table);

  return wrap;
}

// ---------------------------------------------------------------------------
// Cross-exchange market rankings
// ---------------------------------------------------------------------------

function withExchangeTag(rows, ex) {
  return (rows || []).map((r) => ({
    ...r,
    exchange: ex,
  }));
}

function combineAcrossExchanges(
  sectionKey,
  listKey,
  sortKey,
  n = 100
) {
  let all = [];

  for (const ex of Object.keys(EXCHANGE_LABELS)) {
    const sec =
      DATA.exchanges[ex] &&
      DATA.exchanges[ex][sectionKey];

    if (!sec) continue;

    all = all.concat(
      withExchangeTag(sec[listKey], ex)
    );
  }

  all.sort(
    (a, b) =>
      (b[sortKey] || 0) -
      (a[sortKey] || 0)
  );

  return all.slice(0, n);
}

// ---------------------------------------------------------------------------
// Dashboard section builder
// ---------------------------------------------------------------------------

function section(title, note, contentNode) {
  const sec = document.createElement("section");

  sec.className = "section";

  const h = document.createElement("h2");

  h.className = "section-title";

  h.innerHTML = `
    ${title}
    ${
      note
        ? `<span class="note">${note}</span>`
        : ""
    }
  `;

  sec.appendChild(h);

  sec.appendChild(contentNode);

  return sec;
}

// ---------------------------------------------------------------------------
// Historical market trend charts
// Built client-side from data/history.jsonl
// ---------------------------------------------------------------------------

const RANGE_PRESETS = [
  {
    label: "7 Days",
    days: 7,
  },
  {
    label: "30 Days",
    days: 30,
  },
];

// ---------------------------------------------------------------------------
// Group historical snapshots by date
// ---------------------------------------------------------------------------

function dailyBuckets(ctxKey, sectionKey) {
  const byDate = new Map();

  for (const snap of HISTORY) {
    const date = snap.t.slice(0, 10);

    const src =
      ctxKey === "agg"
        ? snap.agg
        : snap[ctxKey];

    const sec = src && src[sectionKey];

    if (!sec) continue;

    // Use the final chronological snapshot
    // recorded for each day.

    byDate.set(date, sec);
  }

  return Array.from(byDate.entries())
    .sort((a, b) =>
      a[0] < b[0] ? -1 : 1
    )
    .map(([date, sec]) => ({
      date,
      sec,
    }));
}

// ---------------------------------------------------------------------------
// Calculate chart axis maximum
// ---------------------------------------------------------------------------

function niceMax(v) {
  if (v <= 0) return 1;

  const mag = Math.pow(
    10,
    Math.floor(Math.log10(v))
  );

  const n = v / mag;

  const step =
    n <= 1
      ? 1
      : n <= 2
      ? 2
      : n <= 5
      ? 5
      : 10;

  return step * mag;
}

// ---------------------------------------------------------------------------
// Interactive historical trend chart
// ---------------------------------------------------------------------------

function trendLineChart(
  buckets,
  seriesDef,
  opts = {}
) {
  const stepX = 40;
  const leftPad = 52;
  const rightPad = 10;
  const topPad = 10;
  const chartH = opts.height || 120;
  const bottomPad = 24;

  const n = buckets.length;

  const width =
    leftPad +
    rightPad +
    Math.max(n - 1, 0) * stepX +
    16;

  const height =
    topPad +
    chartH +
    bottomPad;

  const maxVal = niceMax(
    Math.max(
      1,
      ...buckets.flatMap((b) =>
        seriesDef.map(
          (s) => b.sec[s.key] || 0
        )
      )
    )
  );

  const yTicks =
    opts.height && opts.height < 90
      ? [0, 0.5, 1]
      : [0, 0.25, 0.5, 0.75, 1];

  const yToPx = (v) =>
    topPad +
    chartH -
    (v / maxVal) * chartH;

  const xOf = (i) =>
    leftPad + i * stepX + 8;

  const labelEvery = Math.max(
    1,
    Math.ceil(n / 8)
  );

  let svg = `
    <svg
      viewBox="0 0 ${width} ${height}"
      width="${width}"
      height="${height}"
      class="trend-svg"
    >
  `;

  // Render horizontal grid lines and axis labels.

  yTicks.forEach((f) => {
    const v = maxVal * f;

    const y = yToPx(v);

    svg += `
      <line
        x1="${leftPad}"
        y1="${y}"
        x2="${width - rightPad}"
        y2="${y}"
        class="trend-gridline"
      />
    `;

    svg += `
      <text
        x="${leftPad - 8}"
        y="${y + 3}"
        class="trend-ylabel"
        text-anchor="end"
      >
        ${fmtUsd(v)}
      </text>
    `;
  });

  // Render historical market data lines.

  seriesDef.forEach((s) => {
    if (n < 2) return;

    const d = buckets
      .map(
        (b, i) =>
          `${i === 0 ? "M" : "L"}${xOf(
            i
          )},${yToPx(b.sec[s.key] || 0)}`
      )
      .join(" ");

    svg += `
      <path
        d="${d}"
        fill="none"
        stroke="${s.color}"
        stroke-width="2"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
    `;
  });

  // Render endpoint markers.
  // Single-point charts remain visible.

  seriesDef.forEach((s) => {
    buckets.forEach((b, i) => {
      if (n >= 2 && i !== n - 1) return;

      svg += `
        <circle
          cx="${xOf(i)}"
          cy="${yToPx(b.sec[s.key] || 0)}"
          r="4"
          fill="${s.color}"
          stroke="var(--surface-1)"
          stroke-width="2"
        />
      `;
    });
  });

  // Render date labels.

  buckets.forEach((b, i) => {
    if (
      i % labelEvery === 0 ||
      i === n - 1
    ) {
      const label = b.date
        .slice(5)
        .replace("-", "/");

      svg += `
        <text
          x="${xOf(i)}"
          y="${height - 6}"
          class="trend-xlabel"
          text-anchor="middle"
        >
          ${label}
        </text>
      `;
    }
  });

  // Interactive chart crosshair.

  svg += `
    <line
      x1="0"
      y1="${topPad}"
      x2="0"
      y2="${topPad + chartH}"
      class="trend-crosshair"
    />
  `;

  seriesDef.forEach((s, si) => {
    svg += `
      <circle
        r="5"
        fill="${s.color}"
        stroke="var(--surface-1)"
        stroke-width="2"
        class="trend-hoverdot"
        data-si="${si}"
      />
    `;
  });

  svg += `
    <rect
      x="${leftPad}"
      y="${topPad}"
      width="${width - leftPad - rightPad}"
      height="${chartH}"
      class="trend-hit"
      tabindex="0"
    />
  `;

  svg += "</svg>";

  const wrap = document.createElement("div");

  wrap.className = "trend-chart-wrap";

  wrap.innerHTML = svg;

  const tooltip = document.createElement("div");

  tooltip.className = "trend-tooltip";

  tooltip.hidden = true;

  wrap.appendChild(tooltip);

  const crosshair =
    wrap.querySelector(".trend-crosshair");

  const hoverDots =
    wrap.querySelectorAll(".trend-hoverdot");

  // Display historical market data tooltip.

  const showTip = (i, clientX, clientY) => {
    const b = buckets[i];

    if (!b) return;

    const x = xOf(i);

    crosshair.setAttribute("x1", x);
    crosshair.setAttribute("x2", x);

    crosshair.style.opacity = 1;

    seriesDef.forEach((s, si) => {
      hoverDots[si].setAttribute("cx", x);

      hoverDots[si].setAttribute(
        "cy",
        yToPx(b.sec[s.key] || 0)
      );

      hoverDots[si].style.opacity = 1;
    });

    tooltip.innerHTML = "";

    const dateEl =
      document.createElement("div");

    dateEl.className = "trend-tooltip-date";

    dateEl.textContent = b.date;

    tooltip.appendChild(dateEl);

    seriesDef.forEach((s) => {
      const row =
        document.createElement("div");

      row.className = "trend-tooltip-row";

      const key =
        document.createElement("span");

      key.className = "trend-tooltip-key";

      key.style.background = s.color;

      const name =
        document.createElement("span");

      name.textContent = s.label;

      const val =
        document.createElement("b");

      val.textContent = fmtUsd(
        b.sec[s.key] || 0
      );

      row.append(key, name, val);

      tooltip.appendChild(row);
    });

    tooltip.hidden = false;

    // Position the tooltip inside the scrollable
    // chart using the SVG coordinate space.

    tooltip.style.left =
      Math.min(x + 12, width - 160) +
      "px";

    tooltip.style.top =
      Math.max(
        topPad,
        yToPx(maxVal) - 4
      ) + "px";
  };

  const hideTip = () => {
    tooltip.hidden = true;

    crosshair.style.opacity = 0;

    hoverDots.forEach(
      (d) => (d.style.opacity = 0)
    );
  };

  const hit = wrap.querySelector(".trend-hit");

  if (hit) {
    hit.addEventListener("mousemove", (e) => {
      const rect =
        hit.getBoundingClientRect();

      const localX =
        leftPad +
        (e.clientX - rect.left);

      let i = Math.round(
        (localX - leftPad - 8) / stepX
      );

      i = Math.max(
        0,
        Math.min(n - 1, i)
      );

      showTip(
        i,
        e.clientX,
        e.clientY
      );
    });

    hit.addEventListener(
      "mouseleave",
      hideTip
    );

    hit.addEventListener(
      "focus",
      () => showTip(n - 1, 0, 0)
    );

    hit.addEventListener(
      "blur",
      hideTip
    );
  }

  return wrap;
}

// ---------------------------------------------------------------------------
// Chart legends
// ---------------------------------------------------------------------------

function trendLegend(seriesDef) {
  const div = document.createElement("div");

  div.className = "trend-legend";

  seriesDef.forEach((s) => {
    const item =
      document.createElement("span");

    item.className =
      "trend-legend-item";

    item.innerHTML = `
      <i
        class="trend-legend-swatch"
        style="background:${s.color}"
      ></i>
    `;

    item.append(s.label);

    div.appendChild(item);
  });

  return div;
}

// ---------------------------------------------------------------------------
// Trading volume chart series
// ---------------------------------------------------------------------------

const VOLUME_SERIES = [
  {
    key: "total_volume_usd",
    label: "Total",
    color: "var(--text-muted)",
    total: true,
  },
  {
    key: "equity_volume_usd",
    label: "Equity",
    color: "var(--series-equity)",
  },
  {
    key: "commodity_volume_usd",
    label: "Commodity",
    color: "var(--series-commodity)",
  },
];

// ---------------------------------------------------------------------------
// Open interest chart series
// ---------------------------------------------------------------------------

const OI_SERIES = [
  {
    key: "total_oi_usd",
    label: "Total OI",
    color: "var(--text-muted)",
    total: true,
  },
  {
    key: "equity_oi_usd",
    label: "Equity OI",
    color: "var(--series-equity)",
  },
  {
    key: "commodity_oi_usd",
    label: "Commodity OI",
    color: "var(--series-commodity)",
  },
];

// ---------------------------------------------------------------------------
// Historical market trend cards
// ---------------------------------------------------------------------------

function trendCard(
  title,
  ctxKey,
  sectionKey,
  seriesDef,
  days
) {
  const buckets = dailyBuckets(
    ctxKey,
    sectionKey
  ).slice(days ? -days : 0);

  const card =
    document.createElement("div");

  card.className = "trend-card";

  const h = document.createElement("div");

  h.className = "trend-card-title";

  h.textContent = title;

  card.appendChild(h);

  if (!buckets.length) {
    const empty =
      document.createElement("div");

    empty.className = "empty-note";

    empty.textContent =
      "No historical market data available yet. Historical data will accumulate with future updates.";

    card.appendChild(empty);

    return card;
  }

  // Total market volume uses a larger scale
  // than equity and commodity market volume.
  // Separate charts improve readability.

  const totalSeries = seriesDef.filter(
    (s) => s.total
  );

  const partSeries = seriesDef.filter(
    (s) => !s.total
  );

  const totalWrap =
    document.createElement("div");

  totalWrap.className = "trend-subchart";

  const totalLabel =
    document.createElement("div");

  totalLabel.className = "trend-sublabel";

  totalLabel.textContent =
    totalSeries[0].label;

  totalWrap.appendChild(totalLabel);

  totalWrap.appendChild(
    trendLineChart(
      buckets,
      totalSeries,
      {
        height: 64,
      }
    )
  );

  card.appendChild(totalWrap);

  const partWrap =
    document.createElement("div");

  partWrap.className = "trend-subchart";

  partWrap.appendChild(
    trendLegend(partSeries)
  );

  partWrap.appendChild(
    trendLineChart(
      buckets,
      partSeries,
      {
        height: 110,
      }
    )
  );

  card.appendChild(partWrap);

  return card;
}

// ---------------------------------------------------------------------------
// Historical market trends section
// ---------------------------------------------------------------------------

function trendSection(ctxKey, label) {
  const wrap = document.createElement("div");

  const rangeRow =
    document.createElement("div");

  rangeRow.className = "range-row";

  let currentDays = 7;

  const grid = document.createElement("div");

  grid.className = "trend-grid";

  const renderCards = () => {
    grid.innerHTML = "";

    grid.appendChild(
      trendCard(
        "Spot Trading Volume",
        ctxKey,
        "spot",
        VOLUME_SERIES,
        currentDays
      )
    );

    grid.appendChild(
      trendCard(
        "Futures Trading Volume",
        ctxKey,
        "futures",
        VOLUME_SERIES,
        currentDays
      )
    );

    grid.appendChild(
      trendCard(
        "Futures Open Interest",
        ctxKey,
        "futures",
        OI_SERIES,
        currentDays
      )
    );
  };

  RANGE_PRESETS.forEach((preset, i) => {
    const btn =
      document.createElement("button");

    btn.type = "button";

    btn.className =
      "range-btn" +
      (i === 0 ? " active" : "");

    btn.textContent = preset.label;

    btn.addEventListener("click", () => {
      rangeRow
        .querySelectorAll(".range-btn")
        .forEach((b) =>
          b.classList.remove("active")
        );

      btn.classList.add("active");

      currentDays = preset.days;

      renderCards();
    });

    rangeRow.appendChild(btn);
  });

  wrap.appendChild(rangeRow);

  wrap.appendChild(grid);

  renderCards();

  return section(
    label + " Trends",
    "Daily historical snapshots using the final recorded data point of each day",
    wrap
  );
}

// ---------------------------------------------------------------------------
// Render the RWA Market Live dashboard
// ---------------------------------------------------------------------------

function render() {
  const app = document.getElementById("app");

  app.innerHTML = "";

  document.getElementById(
    "updated-at"
  ).textContent =
    "Last updated: " +
    new Date(
      DATA.generated_at
    ).toLocaleString("en-US");

  const errBadge =
    document.getElementById("errors-badge");

  if (DATA.errors && DATA.errors.length) {
    errBadge.hidden = false;

    const count = DATA.errors.length;

    errBadge.textContent =
      count === 1
        ? "1 data source unavailable"
        : `${count} data sources unavailable`;

    errBadge.title = DATA.errors.join("\n");
  } else {
    errBadge.hidden = true;
  }

  if (currentExchange === "all") {
    renderAll(app);
  } else {
    renderExchange(
      app,
      currentExchange
    );
  }
}

// ---------------------------------------------------------------------------
// Global market overview
// ---------------------------------------------------------------------------

function renderAll(app) {
  const overview =
    document.createElement("div");

  overview.className = "stat-grid";

  overview.appendChild(
    statTile(
      "24h Spot Trading Volume (All Exchanges)",
      DATA.aggregate.spot
    )
  );

  overview.appendChild(
    statTile(
      "24h Futures Trading Volume (All Exchanges)",
      DATA.aggregate.futures
    )
  );

  overview.appendChild(
    statTile(
      "Futures Open Interest (All Exchanges)",
      DATA.aggregate.futures,
      OI_KEYS
    )
  );

  app.appendChild(
    section(
      "Global Market Overview",
      "Combined market data from four exchanges — USDT-denominated trading pairs only",
      overview
    )
  );

  // Global historical market trends.

  app.appendChild(
    trendSection(
      "agg",
      "Global Market"
    )
  );

  // Individual exchange market statistics.

  const perExGrid =
    document.createElement("div");

  perExGrid.className = "stat-grid";

  for (const ex of Object.keys(EXCHANGE_LABELS)) {
    const spot =
      DATA.exchanges[ex] &&
      DATA.exchanges[ex].spot;

    const fut =
      DATA.exchanges[ex] &&
      DATA.exchanges[ex].futures;

    const wrap =
      document.createElement("div");

    wrap.innerHTML = `
      <div
        class="section-title"
        style="font-size:14px;margin-bottom:6px"
      >
        ${EXCHANGE_LABELS[ex]}
      </div>
    `;

    const g =
      document.createElement("div");

    g.style.display = "grid";

    g.style.gap = "8px";

    g.appendChild(
      statTile(
        "Spot Trading Volume",
        spot
      )
    );

    if (ex === "binance" && !fut) {
      g.appendChild(
        binanceFuturesRefreshTile()
      );
    } else {
      g.appendChild(
        statTile(
          "24h Futures Trading Volume",
          fut
        )
      );

      g.appendChild(
        statTile(
          "Futures Open Interest",
          fut,
          OI_KEYS
        )
      );
    }

    wrap.appendChild(g);

    perExGrid.appendChild(wrap);
  }

  app.appendChild(
    section(
      "Market Overview by Exchange",
      null,
      perExGrid
    )
  );

  // Global spot equity and commodity rankings.

  const eqSpot = combineAcrossExchanges(
    "spot",
    "equity_ranking",
    "volume_usd",
    200
  );

  const coSpot = combineAcrossExchanges(
    "spot",
    "commodity_ranking",
    "volume_usd",
    200
  );

  const twoColSpot =
    document.createElement("div");

  twoColSpot.className = "two-col";

  twoColSpot.appendChild(
    rankingTable(eqSpot, {
      showExchange: true,
    })
  );

  twoColSpot.appendChild(
    rankingTable(coSpot, {
      showExchange: true,
    })
  );

  app.appendChild(
    section(
      "Spot Market — Equity / Commodity Trading Volume Rankings",
      "Combined rankings across all supported exchanges",
      twoColSpot
    )
  );

  // Global futures equity and commodity rankings.

  const eqFut = combineAcrossExchanges(
    "futures",
    "equity_ranking",
    "volume_usd",
    200
  );

  const coFut = combineAcrossExchanges(
    "futures",
    "commodity_ranking",
    "volume_usd",
    200
  );

  const twoColFut =
    document.createElement("div");

  twoColFut.className = "two-col";

  twoColFut.appendChild(
    rankingTable(eqFut, {
      showExchange: true,
    })
  );

  twoColFut.appendChild(
    rankingTable(coFut, {
      showExchange: true,
    })
  );

  app.appendChild(
    section(
      "Futures Market — Equity / Commodity Trading Volume Rankings",
      "Combined rankings across all supported exchanges",
      twoColFut
    )
  );

  // Top 100 global spot market assets.

  const top100Spot = combineAcrossExchanges(
    "spot",
    "top100",
    "volume_usd",
    100
  );

  app.appendChild(
    section(
      "Spot Market Top 100 (All Assets)",
      "Ranked by 24-hour trading volume across all supported exchanges",
      rankingTable(top100Spot, {
        showExchange: true,
      })
    )
  );

  // Top 100 global futures contracts by open interest.

  const top100Oi = combineAcrossExchanges(
    "futures",
    "top100_oi",
    "oi_usd",
    100
  );

  app.appendChild(
    section(
      "Futures Market Top 100 by Open Interest",
      "Ranked by open interest across all supported exchanges",
      rankingTable(top100Oi, {
        showExchange: true,
        oi: true,
      })
    )
  );
}

// ---------------------------------------------------------------------------
// Individual exchange market dashboard
// ---------------------------------------------------------------------------

function renderExchange(app, ex) {
  const data = DATA.exchanges[ex];

  const label = EXCHANGE_LABELS[ex];

  if (!data) {
    app.appendChild(
      section(
        label,
        null,
        (() => {
          const d =
            document.createElement("div");

          d.className = "empty-note";

          d.textContent =
            "Market data is currently unavailable.";

          return d;
        })()
      )
    );

    return;
  }

  // Exchange market overview.

  const overview =
    document.createElement("div");

  overview.className = "stat-grid";

  overview.appendChild(
    statTile(
      "24h Spot Trading Volume",
      data.spot
    )
  );

  if (ex === "binance" && !data.futures) {
    overview.appendChild(
      binanceFuturesRefreshTile()
    );
  } else {
    overview.appendChild(
      statTile(
        "24h Futures Trading Volume",
        data.futures
      )
    );

    overview.appendChild(
      statTile(
        "Futures Open Interest",
        data.futures,
        OI_KEYS
      )
    );
  }

  app.appendChild(
    section(
      label + " Market Overview",
      null,
      overview
    )
  );

  // Exchange historical trends.

  app.appendChild(
    trendSection(
      ex,
      label
    )
  );

  // Exchange spot market rankings.

  if (data.spot) {
    const twoCol =
      document.createElement("div");

    twoCol.className = "two-col";

    twoCol.appendChild(
      rankingTable(
        data.spot.equity_ranking
      )
    );

    twoCol.appendChild(
      rankingTable(
        data.spot.commodity_ranking
      )
    );

    app.appendChild(
      section(
        "Spot Market — Equity / Commodity Trading Volume Rankings",
        null,
        twoCol
      )
    );

    app.appendChild(
      section(
        "Spot Market Top 100",
        "Ranked by 24-hour trading volume",
        rankingTable(
          data.spot.top100
        )
      )
    );
  } else {
    app.appendChild(
      section(
        "Spot Market",
        null,
        (() => {
          const d =
            document.createElement("div");

          d.className = "empty-note";

          d.textContent =
            `${label} does not have available spot market data.`;

          return d;
        })()
      )
    );
  }

  // Exchange futures market rankings.

  if (data.futures) {
    const twoCol2 =
      document.createElement("div");

    twoCol2.className = "two-col";

    twoCol2.appendChild(
      rankingTable(
        data.futures.equity_ranking
      )
    );

    twoCol2.appendChild(
      rankingTable(
        data.futures.commodity_ranking
      )
    );

    app.appendChild(
      section(
        "Futures Market — Equity / Commodity Trading Volume Rankings",
        null,
        twoCol2
      )
    );

    app.appendChild(
      section(
        "Futures Market Top 100 by Open Interest",
        null,
        rankingTable(
          data.futures.top100_oi,
          {
            oi: true,
          }
        )
      )
    );
  }
}

// ---------------------------------------------------------------------------
// Exchange navigation and filtering
// ---------------------------------------------------------------------------

document
  .getElementById("exchange-tabs")
  .addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");

    if (!btn) return;

    document
      .querySelectorAll(".tab")
      .forEach((t) =>
        t.classList.remove("active")
      );

    btn.classList.add("active");

    currentExchange = btn.dataset.ex;

    if (DATA) {
      render();
    }
  });

// ---------------------------------------------------------------------------
// Initialize RWA Market Live
// ---------------------------------------------------------------------------

load().catch((err) => {
  document.getElementById("app").innerHTML = `
    <div class="empty-note">
      Failed to load market data: ${escapeMarketText(err.message)}
    </div>
  `;

  console.error(
    "RWA Market Live initialization failed:",
    err
  );
});

// Refresh snapshots while the page is visible; no live-stream claim.
setInterval(async () => { if (document.hidden || !DATA) return; try { const r = await fetch("data/data.json", {cache:"no-store"}); if (!r.ok) return; const next = await r.json(); if (next.generated_at !== DATA.generated_at) await load(); } catch (e) { console.warn("Snapshot refresh failed", e); } }, 120000);
