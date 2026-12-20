export type MessageDayDivider = { day: string; label: string };

function localCalendarDay(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, '0');
  return [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

export function messageDayDivider(iso: string, previous: string | undefined, now: number): MessageDayDivider | null {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const day = localCalendarDay(date);
  if (previous && localCalendarDay(new Date(previous)) === day) return null;
  const today = new Date(now);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const label = day === localCalendarDay(today) ? 'Сегодня' : day === localCalendarDay(yesterday) ? 'Вчера' :
    date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
    });
  return { day, label };
}
