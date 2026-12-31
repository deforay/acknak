import type { SimulatorApi } from '../shared';

declare global { const simulator: SimulatorApi; }

export const byId = <Kind extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as Kind;

export function element<Name extends keyof HTMLElementTagNameMap>(name: Name, className = '', content = ''): HTMLElementTagNameMap[Name] {
  const made = document.createElement(name);
  made.className = className;
  made.textContent = content;
  return made;
}

export const icon = (name: string) => {
  const made = element('i', `ph ph-${name}`);
  made.ariaHidden = 'true';
  return made;
};

export function problemLine(problem: string, isNotice = false): HTMLLIElement {
  const line = element('li');
  line.append(icon(isNotice ? 'info' : 'warning'), element('span', '', problem));
  return line;
}

/** The number, name and value of a field, for a row that a person can select. */
export function fieldRow(field: { id: string; name: string }, value: string): HTMLButtonElement {
  const button = element('button');
  button.type = 'button';
  button.append(element('span', 'id', `${field.id} `), element('span', 'name', field.name), element('code', '', value));
  return button;
}
