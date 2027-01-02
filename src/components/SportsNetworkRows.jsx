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

function channelBgClass(network) {
  return network === "star"
    ? "bg-gradient-to-br from-sky-950 via-[#0d2a49] to-[#071526]"
    : "bg-gradient-to-br from-indigo-950 via-[#151e3f] to-[#0a0f22]";
}

function RowCard({ item, onPlay }) {
  const [broken, setBroken] = useState(false);
  const bgCls = channelBgClass(item.network);
  const hasLangBadge = item.langBadge && item.langBadge !== "Sports";

  return (
    <button
      type="button"
      data-tv-focus="true"
      onClick={() => onPlay(item)}
      aria-label={`Watch ${item.name} live${hasLangBadge ? ` (${item.langBadge})` : ""}`}
      className="group block text-left w-full min-h-[64px] rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
    >
      <span
        className={`relative flex items-center justify-center aspect-[16/10] rounded-xl overflow-hidden ${bgCls}
                   ring-1 ring-white/[0.1] group-hover:ring-white/30 group-focus-visible:ring-blue-400
                   group-hover:-translate-y-0.5 transition-all duration-200 motion-reduce:transform-none`}
      >
        {item.poster && !broken ? (
          <img
            src={item.poster}
            alt=""
            width={160}
            height={100}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className={
              item.isCover
                ? "w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                : "max-h-[56%] max-w-[66%] object-contain transition-transform duration-300 group-hover:scale-105 drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)]"
            }
          />
        ) : (
          <span className="flex flex-col items-center justify-center gap-1 px-3 text-center">
            <Tv className="w-5 h-5 text-white/40 tv:hidden" aria-hidden="true" />
            <span className="text-sm sm:text-base tv:text-lg font-extrabold tracking-tight text-white leading-tight line-clamp-2 drop-shadow">
              {item.name}
            </span>
          </span>
        )}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-black tracking-wide text-white">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse motion-reduce:animate-none" aria-hidden="true" />
          LIVE
        </span>
        {item.hd && (
          <span className="absolute top-2 right-2 rounded-md bg-black/75 border border-white/20 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
            HD
          </span>
        )}
        {hasLangBadge && (
          <span className="absolute bottom-2 left-2 rounded-md bg-black/75 border border-white/15 px-2 py-0.5 text-[11px] font-bold text-gray-100">
            {item.langBadge}
          </span>
        )}
      </span>
      <span className="block mt-2 px-0.5">
        <span className="block text-[13px] sm:text-sm tv:text-base font-semibold text-white truncate">
          {item.name}
        </span>
        <span className="block text-xs text-gray-400 truncate">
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
    const mapSportsCh = (c, network) => {
      const cid = String(c.channel_id || c.id || "");
      const cname = String(c.channel_name || c.name || "Sports").trim();
      const poster = c.channel_logo || c.logo || logoMap.get(normName(cname)) || "";
      const lang = languageOf(cname) || "English";
      return {
        key: `sp:${cid}`,
        network,
        name: cname,
        poster,
        isCover: false,
        hd: isHD(cname),
        langBadge: lang,
        sub: [lang, isHD(cname) ? "HD" : ""].filter(Boolean).join(" · ") || "Live TV",
        src: `${PLAYER_BASE}?tab=sports&id=${encodeURIComponent(cid)}&solo=1`,
      };
    };

    const sonyFx = sonyLive.map((m) => ({
      key: `sonyfx:${m.id}`,
      network: "sony",
      name: m.name,
      poster: posterFor(m),
      isCover: true,
      hd: isHD(m.name),
      langBadge: m.lang || "",
      sub: [m.event, m.category, m.lang].filter(Boolean).join(" · ") || "SonyLiv",
      src: tabItemUrl(PLAYER_BASE, "sony", m.id, true),
    }));

    const sonyChannels = sportsList
      .filter((c) => /^sony/i.test(String(c?.channel_name || c?.name || "")))
      .map((c) => mapSportsCh(c, "sony"));

    const starChannels = sportsList
      .filter((c) => /^star\s*sports/i.test(String(c?.channel_name || c?.name || "")))
      .map((c) => mapSportsCh(c, "star"));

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
