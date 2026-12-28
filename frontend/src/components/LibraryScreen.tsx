import { useState } from "react";
import type { Job } from "../jobs";
import { formatBytes, sortedLibrary, type LibraryEntry } from "../library";
import { loadPosition } from "../storage";
import { formatTime } from "../utils";
import { useI18n } from "../contexts/I18nContext";
import { Item, Page, Sheet, fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";

interface Props {
  entries: LibraryEntry[];
  jobs: Job[];
  currentId: string | null;
  onOpen: (e: LibraryEntry) => void;
  onMake: (e: LibraryEntry) => void;
  onQueue: () => void;
  onGallery: () => void;
  onMany: () => void;
  onLink: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onDeleteSubs: (id: string) => void;
  onDeleteAll: () => void;
}

type Filter = "all" | "yes" | "no";

export default function LibraryScreen(p: Props) {
  const { t } = useI18n();
  const num = useNum();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<LibraryEntry | null>(null);
  const [rename, setRename] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"one" | "all" | null>(null);

  const all = sortedLibrary(p.entries);
  const withSubs = all.filter((e) => e.lines > 0).length;
  const q = query.trim().toLowerCase();
  const list = all.filter((e) => (filter === "all" || (filter === "yes") === e.lines > 0) && (!q || e.title.toLowerCase().includes(q)));
  const waiting = p.jobs.filter((j) => j.status === "queued" || j.status === "running").length;
  const used = all.reduce((n, e) => n + (e.hasVideo ? e.sizeBytes ?? 0 : 0), 0);

  const close = () => {
    setMenu(null);
    setRename(null);
    setConfirm(null);
  };

  const row = (e: LibraryEntry) => {
    const job = p.jobs.find((j) => j.id === e.id);
    const busy = job && (job.status === "running" || job.status === "queued");
    const resume = loadPosition(e.id);
    const meta = [
      e.kind === "youtube" ? t.libYouTube : t.libGallery,
      e.kind === "local" && !e.hasVideo && !e.linked ? t.libNeedsFile : formatBytes(e.sizeBytes),
      resume > 3 ? `${t.libResume} ${num(formatTime(resume))}` : "",
    ].filter(Boolean);
    return (
      <div className={`vrow${e.id === p.currentId ? " current" : ""}`} key={e.id}>
        <button type="button" className="row" onClick={() => p.onOpen(e)}>
          <span className="tile ico">
            {e.thumb ? <img src={e.thumb} alt="" loading="lazy" /> : <Icon name="audio-lines" size={20} />}
            {e.lines > 0 && !busy && <i className="ok"><Icon name="check" size={11} weight={3.6} /></i>}
          </span>
          <span className="nm">
            <b dir="auto">{e.title}</b>
            <small>
              <span className={e.lines > 0 ? "g" : ""}>{job?.status === "running" ? t.making : e.lines > 0 ? t.hasSubs : t.noSubs}</span>
              {meta.map((m) => <span key={m}> · <bdi>{m}</bdi></span>)}
            </small>
          </span>
        </button>
        {job?.status === "running" ? <em className="pct">{num(Math.round(job.progress * 100))}٪</em>
          : job?.status === "queued" ? <em className="pct">{t.inQueue}</em>
          : e.kind === "local" && e.lines === 0 ? <button type="button" className="black" onClick={() => p.onMake(e)}>{t.make}</button>
          : null}
        <button type="button" className="ib" onClick={() => setMenu(e)} aria-label={`${t.more}: ${e.title}`}>
          <Icon name="ellipsis-vertical" size={18} />
        </button>
      </div>
    );
  };

  const add = (icon: "image" | "list-plus" | "link", name: string, note: string, go: () => void, label: string) => (
    <div className="row">
      <span className="tile ico"><Icon name={icon} size={20} /></span>
      <span className="nm"><b>{name}</b><small>{note}</small></span>
      <button type="button" className="black" onClick={go}>{label}</button>
    </div>
  );

  return (
    <>
      <Page title={t.library} sub={fill(t.libSummary, { n: num(all.length), m: num(all.length - withSubs) })}>
        <div className="chips">
          {([["all", t.filterAll, all.length], ["yes", t.hasSubs, withSubs], ["no", t.noSubs, all.length - withSubs]] as const).map(([k, l, n]) => (
            <button type="button" key={k} className={filter === k ? "on" : ""} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {l} {num(n)}
            </button>
          ))}
        </div>
        <button type="button" className="qcard" onClick={p.onQueue}>
          <Icon name="list-plus" />
          <span>
            <b>{t.queueTitle}</b>
            <small>{waiting ? fill(t.queueCount, { n: num(waiting) }) : t.queueTeaser}</small>
          </span>
          <span className="chev go-chev"><Icon name="chevron-right" size={18} /></span>
        </button>
        {all.length > 4 && (
          <label className="field search-field">
            <Icon name="search" size={18} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.libSearch} aria-label={t.libSearch} dir="auto" />
          </label>
        )}
        <div className="card">
          <h4>{t.videos}</h4>
          {list.map(row)}
          {!list.length && <p className="hint">{all.length ? t.libNoResults : t.libEmptyHint}</p>}
        </div>
        <div className="card">
          <h4>{t.addVideo}</h4>
          {add("image", t.gallery, t.galleryNote, p.onGallery, t.choose)}
          {add("list-plus", t.manyVideos, t.manyNote, p.onMany, t.choose)}
          {add("link", "YouTube", t.linkNote, p.onLink, t.link)}
        </div>
        {all.length > 0 && (
          <>
            {used > 0 && <p className="hint center">{t.libStorage}: <bdi>{formatBytes(used)}</bdi></p>}
            <button type="button" className="soft wide danger" onClick={() => setConfirm("all")}>{t.libDeleteAll}</button>
          </>
        )}
      </Page>

      <Sheet open={!!menu && !confirm && rename === null} title={<bdi>{menu?.title}</bdi>} onClose={close}>
        <Item icon="play" label={menu?.kind === "local" && !menu.hasVideo && !menu.linked ? t.libAttach : t.libOpen} onClick={() => { if (menu) p.onOpen(menu); close(); }} />
        <Item icon="pencil" label={t.libRename} onClick={() => setRename(menu?.title ?? "")} />
        {!!menu?.lines && <Item icon="captions-off" label={t.deleteSubs} onClick={() => { if (menu) p.onDeleteSubs(menu.id); close(); }} />}
        <Item icon="trash-2" danger label={t.libDelete} onClick={() => setConfirm("one")} />
      </Sheet>

      <Sheet open={rename !== null} title={t.libRename} onClose={close}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (menu && rename) p.onRename(menu.id, rename);
            close();
          }}
        >
          <label className="field"><input value={rename ?? ""} onChange={(e) => setRename(e.target.value)} maxLength={120} autoFocus dir="auto" aria-label={t.libRename} /></label>
          <button type="submit" className="black wide gap">{t.libSave}</button>
        </form>
      </Sheet>

      <Sheet open={!!confirm} title={confirm === "all" ? t.libConfirmAll : t.libConfirm} onClose={close}>
        <p className="hint center">{confirm === "all" ? t.libConfirmAllDetail : t.libConfirmDetail}</p>
        <div className="two">
          <button type="button" className="soft" onClick={close}>{t.libCancel}</button>
          <button type="button" className="black danger" onClick={() => { if (confirm === "all") p.onDeleteAll(); else if (menu) p.onDelete(menu.id); close(); }}>{t.libYes}</button>
        </div>
      </Sheet>
    </>
  );
}
