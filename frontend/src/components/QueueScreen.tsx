import type { Job } from "../jobs";
import { clearFinished, moveUp, removeJob, retryJob, stopJob } from "../jobs";
import type { LibraryEntry } from "../library";
import { useI18n } from "../contexts/I18nContext";
import { Line, Switch, fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";
import { errorText, runningText, barPercent, spokenName } from "./jobText";

interface Props {
  jobs: Job[];
  library: LibraryEntry[];
  awake: boolean;
  onAwake: (v: boolean) => void;
  onBack: () => void;
  onAdd: () => void;
  onOpen: (id: string) => void;
  /** The job needs an answer: which audio / language. */
  onChoose: (id: string) => void;
  onPickFile: (id: string) => void;
}

export default function QueueScreen({ jobs, library, awake, onAwake, onBack, onAdd, onOpen, onChoose, onPickFile }: Props) {
  const { t } = useI18n();
  const num = useNum();
  const waiting = jobs.filter((j) => j.status !== "done");
  const done = jobs.filter((j) => j.status === "done");
  const thumb = (id: string) => library.find((e) => e.id === id)?.thumb;

  const tile = (id: string) => (
    <span className="tile ico">{thumb(id) ? <img src={thumb(id)} alt="" /> : <Icon name="audio-lines" size={20} />}</span>
  );

  const row = (j: Job, i: number) => {
    const status =
      j.status === "running" ? runningText(t, j, num)
      : j.status === "queued" ? t.queueWaiting
      : j.status === "stopped" ? t.queueStopped
      : j.status === "needs-file" ? t.queueNeedsFile
      : errorText(t, j.error);
    return (
      <div className={`q${j.status === "running" ? " run" : ""}`} key={j.id}>
        <em>{num(i + 1)}</em>
        {tile(j.id)}
        <span className="nm">
          <b dir="auto">{j.title}</b>
          <small className={j.status === "error" ? "bad" : ""}>
            {status}
            {j.lang !== "en" && <> · <bdi>{spokenName(t, j.lang)}</bdi></>}
          </small>
          {j.status === "error" && j.detail && j.error !== "net" && j.error !== "pick-track" && <small className="detail" dir="ltr">{j.detail}</small>}
          {j.status === "running" && (
            <i className={`bar2${j.phase === "downloading" ? " dl" : ""}`} role="progressbar" aria-valuenow={barPercent(j)} aria-valuemin={0} aria-valuemax={100}>
              <u style={{ width: `${barPercent(j)}%` }} />
            </i>
          )}
          {j.status === "needs-file" && <button type="button" className="soft" onClick={() => onPickFile(j.id)}>{t.queuePickFile}</button>}
          {j.status === "error" && j.error === "pick-track" && <button type="button" className="soft" onClick={() => onChoose(j.id)}>{t.chooseAudio}</button>}
        </span>
        {j.status === "queued" && waiting.slice(0, i).some((x) => x.status === "queued") && (
          <button type="button" className="ib" onClick={() => moveUp(j.id)} aria-label={t.queueUp}><Icon name="chevron-up" size={18} /></button>
        )}
        {(j.status === "running" || j.status === "queued") && (
          <button type="button" className="ib" onClick={() => stopJob(j.id)} aria-label={t.stop}><Icon name="pause" size={17} /></button>
        )}
        {(j.status === "stopped" || (j.status === "error" && j.error !== "pick-track")) && (
          <button type="button" className="ib" onClick={() => void retryJob(j.id)} aria-label={t.retry}><Icon name="refresh-cw" size={17} /></button>
        )}
        <button type="button" className="ib" onClick={() => removeJob(j.id)} aria-label={t.queueRemove}><Icon name="x" size={17} /></button>
      </div>
    );
  };

  return (
    <section className="scr on page sub">
      <header className="top">
        <button type="button" className="ib" onClick={onBack} aria-label={t.back}><Icon name="arrow-left" /></button>
        <b className="ttl">{t.queueTitle}</b>
        <span className="ib" />
      </header>
      <div className="scroll">
        <p className="qhint">{t.queueHint}</p>
        <div className="card">
          <Line label={t.keepAwake}><Switch on={awake} label={t.keepAwake} onChange={onAwake} /></Line>
        </div>
        <button type="button" className="black wide" onClick={onAdd}>
          <Icon name="plus" size={18} weight={2.4} /> {t.queueAdd}
        </button>
        {waiting.length ? (
          <div className="card gap">
            <h4>{fill(t.queueCount, { n: num(waiting.length) })}</h4>
            {waiting.map(row)}
          </div>
        ) : (
          <div className="card empty gap">{t.queueEmpty}</div>
        )}
        {done.length > 0 && (
          <div className="card gap">
            <h4>{t.queueDone}</h4>
            {done.map((j) => (
              <button type="button" className="row" key={j.id} onClick={() => onOpen(j.id)}>
                {tile(j.id)}
                <span className="nm">
                  <b dir="auto">{j.title}</b>
                  <small className="g">{t.hasSubs}</small>
                </span>
                <span className="chev go-chev"><Icon name="chevron-right" size={18} /></span>
              </button>
            ))}
            <button type="button" className="soft wide" onClick={clearFinished}>{t.queueClear}</button>
          </div>
        )}
      </div>
    </section>
  );
}
