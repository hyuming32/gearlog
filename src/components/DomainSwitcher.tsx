import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';

/** 頂部領域切換：全部 / 露營 / 攝影 / …（之後新增的領域會自動出現） */
export function DomainSwitcher() {
  const { current, setCurrent, domains } = useDomain();
  return (
    <div className="segmented" role="tablist">
      <button className={current === ALL_DOMAINS ? 'on' : ''} onClick={() => setCurrent(ALL_DOMAINS)}>
        全部
      </button>
      {domains.map((d) => (
        <button key={d.id} className={current === d.id ? 'on' : ''} onClick={() => setCurrent(d.id)}>
          {d.icon} {d.name}
        </button>
      ))}
    </div>
  );
}
