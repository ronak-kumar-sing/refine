import { USES } from '../data/content.js';
import { Container } from './ui.jsx';

export default function Strip() {
  return (
    <section aria-label="What people write" className="border-y border-line bg-surface">
      <Container className="flex flex-col items-start gap-3.5 py-5.5 lg:flex-row lg:items-center lg:gap-10">
        <span className="shrink-0 text-[0.8rem] font-semibold tracking-[0.08em] text-muted uppercase">
          Made for everyday writing
        </span>
        <ul className="flex flex-1 flex-wrap gap-x-8 lg:justify-between gap-y-3 font-serif text-[1.22rem] text-ink-2 opacity-75">
          {USES.map((use) => (
            <li key={use}>{use}</li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
