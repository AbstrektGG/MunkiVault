// An on/off switch with a title and a line of help, for settings forms.
export function Switch({ name, checked, title, help }: { name: string; checked: boolean; title: string; help: string }) {
  return (
    <label className="switch-row">
      <input type="checkbox" role="switch" name={name} defaultChecked={checked} />
      <span className="switch" aria-hidden />
      <span><strong>{title}</strong><span className="muted small">{help}</span></span>
    </label>
  );
}
