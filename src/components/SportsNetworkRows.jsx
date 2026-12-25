import React, { useEffect, useMemo, useState } from "react";
import { Radio, Tv } from "lucide-react";
import ScrollRow from "./ScrollRow";
import LiveViewer from "./LiveViewer";
import { fetchTabFeed, tabItemUrl, posterFor, PLAYER_BASE } from "../utils/liveTabs";
import { oneperMatch } from "../utils/langs";
import { languageOf, isHD, displayName } from "../utils/channelMeta";
import { warmPlayer } from "../utils/liveSources";

const WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const ALLROUNDER_SPORTS_JSON =
  "https://raw.githubusercontent.com/dilzyking/allrounder2.0/refs/heads/main/api/sports.json";

const normName = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/\bsports\s+ten\b/g, "sports")
    .replace(/\s+/g, " ")
    .trim();

function RowCard({ item, onPlay }) {
  const [broken, setBroken] = useState(false);
  return (
    <button
      type="button"
      onClick={() => onPlay(item)}
      aria-label={`Watch ${item.name} live`}
      className="group block text-left w-full focus:outline-none"
    >
      <span
        className="relative flex items-center justify-center aspect-[16/10] rounded-xl overflow-hidden
                   bg-[radial-gradient(ellipse_at_center,_#1d1d27_0%,_#111118_70%)]
                   ring-1 ring-white/[0.07] group-hover:ring-white/25 group-focus-visible:ring-blue-400
                   group-hover:-translate-y-0.5 transition-all duration-200 motion-reduce:transform-none"
      >
        {item.poster && !broken ? (
          <img
            src={item.poster}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className={
              item.isCover
                ? "w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                : "max-h-[58%] max-w-[68%] object-contain transition-transform duration-300 group-hover:scale-105 drop-shadow-[0_4px_18px_rgba(0,0,0,0.5)]"
            }
          />
        ) : (
          <span className="flex flex-col items-center gap-1.5 text-white/30 px-3 text-center">
            <Tv className="w-6 h-6" aria-hidden="true" />
            <span className="text-[11px] font-semibold line-clamp-2">{item.name}</span>
          </span>
        )}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wide text-white">
          <span className="w-1 h-1 rounded-full bg-white animate-pulse motion-reduce:animate-none" aria-hidden="true" />
          LIVE
        </span>
        {item.hd && (
          <span className="absolute top-2 right-2 rounded-md bg-black/60 border border-white/10 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-white/80">
            HD
          </span>
        )}
      </span>
      <span className="block mt-2 px-0.5">
        <span className="block text-[13px] sm:text-sm font-semibold text-white truncate">
          {item.name}
        </span>
        <span className="block text-[11px] text-gray-500 truncate">
          {item.sub || "Live"}
        </span>
      </span>
    </button>
  );
}

function NetworkRow({ title, count, items, onPlay }) {
  if (!items.length) return null;
  return (
    <section className="mt-8 sm:mt-10">
      <div className="flex items-center gap-2.5 mb-3 sm:mb-4">
        <Radio className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
        <h2 className="text-lg sm:text-[22px] font-bold text-white tracking-tight">{title}</h2>
        <span className="text-xs font-bold text-gray-500">{count}</span>
      </div>
      <ScrollRow gap="gap-3 sm:gap-4" label={title}>
        {items.map((item) => (
          <div key={item.key} className="shrink-0 w-[164px] sm:w-[220px] lg:w-[250px]">
            <RowCard item={item} onPlay={onPlay} />
          </div>
        ))}
      </ScrollRow>
    </section>
  );
}

export default function SportsNetworkRows() {
  const [sonyLive, setSonyLive] = useState([]);
  const [sportsList, setSportsList] = useState([]);
  const [logoMap, setLogoMap] = useState(() => new Map());
  const [viewer, setViewer] = useState(null); // { title, src, poster }

  useEffect(() => {
    warmPlayer();
    let alive = true;
    const ts = Date.now();

    // 1. SonyLiv live events (?feed=sonyliv)
    fetchTabFeed("sony")
      .then((res) => {
        if (alive) setSonyLive(oneperMatch(res?.live || []));
      })
      .catch(() => {});

    // 2. Allrounder 2.0 sports.json (via worker, fallback direct raw)
    (async () => {
      for (const u of [`${WORKER}?feed=sports&_=${ts}`, `${ALLROUNDER_SPORTS_JSON}?_=${ts}`]) {
        try {
          const r = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(15000) });
          if (!r.ok) continue;
          const b = await r.json();
          const list = Array.isArray(b) ? b : b?.channels;
          if (Array.isArray(list) && list.length) {
            if (alive) setSportsList(list);
            break;
          }
        } catch {
          // try fallback
        }
      }
    })();

    // 3. Optional channel logos from Hotstar / JioTV feeds
    Promise.allSettled([
      fetch(`${WORKER}?feed=hotstar`).then((r) => (r.ok ? r.json() : null)),
      fetch(`${WORKER}?_=${ts}`).then((r) => (r.ok ? r.json() : null)),
    ]).then(([hsR, jioR]) => {
      if (!alive) return;
      const map = new Map();
      const hsList = hsR.status === "fulfilled" && Array.isArray(hsR.value?.channels) ? hsR.value.channels : [];
      for (const c of hsList) {
        if (c?.name && c?.logo) map.set(normName(displayName(c.name)), c.logo);
      }
      const jioList = jioR.status === "fulfilled"
        ? (Array.isArray(jioR.value) ? jioR.value : (jioR.value?.channels || []))
        : [];
      for (const c of jioList) {
        const n = c?.channel_name || c?.name;
        const l = c?.channel_logo || c?.logo;
        if (n && l) map.set(normName(n), l);
      }
      if (map.size) setLogoMap(map);
    });

    return () => {
      alive = false;
    };
  }, []);

  const { sonyItems, starItems } = useMemo(() => {
    const mapSportsCh = (c) => {
      const cid = String(c.channel_id || c.id || "");
      const cname = String(c.channel_name || c.name || "Sports").trim();
      const poster = c.channel_logo || c.logo || logoMap.get(normName(cname)) || "";
      const lang = languageOf(cname);
      return {
        key: `sp:${cid}`,
        name: cname,
        poster,
        isCover: false,
        hd: isHD(cname),
        sub: lang || "Sports",
        src: `${PLAYER_BASE}?tab=sports&id=${encodeURIComponent(cid)}&solo=1`,
      };
    };

    const sonyFx = sonyLive.map((m) => ({
      key: `sonyfx:${m.id}`,
      name: m.name,
      poster: posterFor(m),
      isCover: true,
      hd: false,
      sub: [m.event, m.category, m.lang].filter(Boolean).join(" · ") || "SonyLiv",
      src: tabItemUrl(PLAYER_BASE, "sony", m.id, true),
    }));

    const sonyChannels = sportsList
      .filter((c) => /^sony/i.test(String(c?.channel_name || c?.name || "")))
      .map(mapSportsCh);

    const starChannels = sportsList
      .filter((c) => /^star\s*sports/i.test(String(c?.channel_name || c?.name || "")))
      .map(mapSportsCh);

    return {
      sonyItems: [...sonyFx, ...sonyChannels],
      starItems: starChannels,
    };
  }, [sonyLive, sportsList, logoMap]);

  if (!sonyItems.length && !starItems.length) return null;

  return (
    <>
      <NetworkRow
        title="SonyLiv"
        count={sonyItems.length}
        items={sonyItems}
        onPlay={(item) => setViewer({ title: item.name, src: item.src, poster: item.poster, section: "SonyLiv" })}
      />
      <NetworkRow
        title="Star Sports"
        count={starItems.length}
        items={starItems}
        onPlay={(item) => setViewer({ title: item.name, src: item.src, poster: item.poster, section: "Star Sports" })}
      />
      <LiveViewer
        open={!!viewer}
        title={viewer?.title || ""}
        src={viewer?.src || ""}
        poster={viewer?.poster}
        streamType="live_sports"
        section={viewer?.section || "Sports Channels"}
        onClose={() => setViewer(null)}
      />
    </>
  );
}
