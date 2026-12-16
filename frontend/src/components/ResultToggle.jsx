import Icon from './Icon';

// options: [{ value, label, color: 'green'|'red'|'yellow' }]; without a colour it is a plain switch
export default function ResultToggle({ value, onChange, options, label }) {
  const result = options.some((o) => o.color);
  return (
    <div className={result ? 'choice' : 'switcher'} role="group" aria-label={label}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button type="button" key={o.value} aria-pressed={on} className={on ? `on ${o.color || ''}` : ''} onClick={() => onChange(o.value)}>
            {o.label}
            {result && on && <Icon name={o.color === 'green' ? 'check' : 'close'} size={24} />}
          </button>
        );
      })}
    </div>
  );
}
