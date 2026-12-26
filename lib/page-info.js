"use strict";

/**
 * What search engines and link previews are told about each page.
 *
 * Google may list the home page, the map and the searches between two
 * stations.  Travel dates and chosen trips belong to the plain search, and
 * trains and stations opened on the map belong to the map.
 */

const CITIES = {
  NDLS: "New Delhi", BCT: "Mumbai", HWH: "Kolkata (Howrah)", MAS: "Chennai", SBC: "Bengaluru", PUNE: "Pune",
  ADI: "Ahmedabad", SC: "Hyderabad (Secunderabad)", JP: "Jaipur", LKO: "Lucknow", PNBE: "Patna", BPL: "Bhopal",
  CNB: "Kanpur", BSB: "Varanasi", NGP: "Nagpur", GHY: "Guwahati", ERS: "Kochi (Ernakulam)",
  TVC: "Thiruvananthapuram", ASR: "Amritsar", JAT: "Jammu", BBS: "Bhubaneswar", ST: "Surat", INDB: "Indore",
  CDG: "Chandigarh", DDN: "Dehradun", VSKP: "Visakhapatnam", MDU: "Madurai", MAO: "Goa (Madgaon)",
};

// Searches listed for Google, in both directions.
const POPULAR = [
  ["NDLS", "BCT"], ["NDLS", "HWH"], ["NDLS", "PNBE"], ["NDLS", "LKO"], ["NDLS", "BSB"], ["NDLS", "JP"], ["NDLS", "ASR"],
  ["NDLS", "JAT"], ["NDLS", "CDG"], ["NDLS", "DDN"], ["NDLS", "SBC"], ["NDLS", "MAS"], ["NDLS", "BPL"], ["BCT", "ADI"],
  ["BCT", "JP"], ["HWH", "MAS"], ["HWH", "BBS"], ["HWH", "GHY"], ["PUNE", "SBC"], ["SBC", "MAS"], ["SC", "VSKP"], ["MAS", "MDU"],
];

const HOME = {
  title: "RailScanner: find trains, connections and routes across India",
  description:
    "Search direct trains and quick connections between any two stations in India, see running days and stops, and explore the whole railway network on one map.",
  path: "/",
};
const MAP = {
  title: "India railway map: lines, stations and train routes · RailScanner",
  description:
    "An interactive map of the Indian railway network. Search a station or train to see its route, stops, timings and running days, or browse all 17 railway zones.",
  path: "/map",
};

const ENQUIRY = {
  title: "Enquiry: ask about trains · RailScanner",
  description: "Ask about trains, stops and times across India in your own words, in English or Hindi.",
  path: "/enquiry",
  hidden: true,
};

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const journeyPath = (from, to) => `/journey?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

/** "HOWRAH JN" reads "Howrah Junction". */
function placeName(station) {
  const code = station.code.toUpperCase();
  if (CITIES[code]) return CITIES[code];
  return station.name
    .toLowerCase()
    .replace(/(^|[\s(.-])\p{L}/gu, (start) => start.toUpperCase())
    .replace(/\bJn\b\.?/, "Junction");
}

function pageInfo(pathname, query, stationByCode) {
  if (pathname === "/map") return MAP;
  if (pathname === "/enquiry") return ENQUIRY;
  if (pathname !== "/journey") return HOME;

  const station = (code) => stationByCode.get(String(code || "").toUpperCase());
  const from = station(query.from);
  const to = station(query.to);
  if (!from || !to || from === to) {
    return { title: "Find a train · RailScanner", description: HOME.description, path: "/journey", hidden: true };
  }
  const [a, b] = [placeName(from), placeName(to)];
  return {
    title: `${a} to ${b} trains: times and connections · RailScanner`,
    description: `Trains from ${a} (${from.code}) to ${b} (${to.code}), quickest first: direct trains and connections with departure times, running days and total journey time.`,
    path: journeyPath(from.code, to.code),
  };
}

/** Fills in the part of index.html between the "page info" comments. */
function withPageInfo(html, info, site) {
  const [title, description, address, picture] = [info.title, info.description, site + info.path, `${site}/preview.jpg`].map(escape);
  const about = { "@context": "https://schema.org", "@type": "WebSite", name: "RailScanner", url: `${site}/` };
  const tags = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    info.hidden ? `<meta name="robots" content="noindex" />` : `<link rel="canonical" href="${address}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="RailScanner" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${address}" />`,
    `<meta property="og:image" content="${picture}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...(info.path === "/" ? [`<script type="application/ld+json">${JSON.stringify(about)}</script>`] : []),
  ];
  return html.replace(/<!-- page info -->[\s\S]*<!-- end of page info -->/, () => tags.join("\n    "));
}

function sitemap(site) {
  const paths = ["/", "/map", ...POPULAR.flatMap(([a, b]) => [journeyPath(a, b), journeyPath(b, a)])];
  const rows = paths.map((path) => `  <url><loc>${escape(site + path)}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

// Search engines need the rest of /api/ to see the trains on a page.
const robots = (site) => `User-agent: *\nDisallow: /api/visits\nDisallow: /api/ai\n\nSitemap: ${site}/sitemap.xml\n`;

module.exports = { pageInfo, withPageInfo, sitemap, robots, POPULAR };
