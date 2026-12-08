import { Group, Input, Popover, Stack, Text } from '@mantine/core';
import { DatePicker, TimeInput, type DatesRangeValue } from '@mantine/dates';
import dayjs from 'dayjs';
import { useId, useState } from 'react';
import { serverClock } from '../../api/server-clock';
import { Button } from '../Button';

/** ISO UTC instants; null = open end. */
export interface DateTimeRange {
  from: string | null;
  to: string | null;
}

interface Draft {
  range: DatesRangeValue<string>;
  fromTime: string;
  toTime: string;
}

const DAY = 'YYYY-MM-DD';
const TIME = 'HH:mm';
const SHOWN = 'D MMM YYYY, HH:mm';
const DEFAULT_FROM_TIME = '00:00';
const DEFAULT_TO_TIME = '23:59';

function draftFrom(value: DateTimeRange): Draft {
  const from = value.from ? dayjs(value.from) : null;
  const to = value.to ? dayjs(value.to) : null;
  return {
    range: [from?.format(DAY) ?? null, to?.format(DAY) ?? null],
    fromTime: from?.format(TIME) ?? DEFAULT_FROM_TIME,
    toTime: to?.format(TIME) ?? DEFAULT_TO_TIME,
  };
}

/**
 * Local calendar day + wall time → ISO UTC; null when the time is incomplete. `endOfMinute` makes an end
 * cover its whole minute (the API's opensTo is inclusive: "until 23:59" includes 23:59:30). The Date
 * constructor applies the zone offset of that day, so DST is handled; an ambiguous fall-back time
 * (e.g. 01:30 twice) resolves to the earlier offset.
 */
function toIso(day: string, time: string, endOfMinute = false): string | null {
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!t) return null;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const [s, ms] = endOfMinute ? [59, 999] : [0, 0];
  return new Date(y, m - 1, d, Number(t[1]), Number(t[2]), s, ms).toISOString();
}

function triggerText(value: DateTimeRange): string {
  const f = value.from ? dayjs(value.from).format(SHOWN) : null;
  const t = value.to ? dayjs(value.to).format(SHOWN) : null;
  if (f && t) return `${f} – ${t}`;
  if (f) return `From ${f}`;
  if (t) return `Until ${t}`;
  return 'Any time';
}

/**
 * One trigger, one popover: a range calendar plus from/to times, edited as a draft and emitted on
 * Apply as ISO UTC. The user picks wall times in the browser's zone; the API only ever sees UTC.
 */
export function DateTimeRangePicker({
  value,
  onChange,
  label = 'Opens',
}: {
  value: DateTimeRange;
  onChange: (value: DateTimeRange) => void;
  label?: string;
}) {
  const labelId = useId();
  const reversedId = useId();
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(value));
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const open = () => {
    setDraft(draftFrom(value)); // every opening starts from the applied value, not a stale draft
    setOpened(true);
  };

  const [startDay, endDay] = draft.range;
  const from = startDay ? toIso(startDay, draft.fromTime) : null;
  // One picked day and no end day = open-ended ("from that moment on"); click a day twice for a single day.
  const to = endDay ? toIso(endDay, draft.toTime, true) : null;
  const reversed = from !== null && to !== null && from > to;
  const canApply = from !== null && (endDay === null || to !== null) && !reversed;

  const emit = (next: DateTimeRange) => {
    onChange(next);
    setOpened(false);
  };

  return (
    <Stack gap={4}>
      <Input.Label id={labelId} component="span">
        {label}
      </Input.Label>
      <Popover opened={opened} onChange={setOpened} trapFocus closeOnEscape returnFocus position="bottom-start" shadow="md">
        <Popover.Target>
          <Button
            variant="default"
            // Popover.Target replaces the button's id, so name it directly: "Opens: Any time".
            aria-label={`${label}: ${triggerText(value)}`}
            onClick={() => (opened ? setOpened(false) : open())}
          >
            {triggerText(value)}
          </Button>
        </Popover.Target>
        <Popover.Dropdown aria-labelledby={labelId}>
          <Stack gap="sm">
            <DatePicker
              type="range"
              allowSingleDateInRange
              value={draft.range}
              defaultDate={startDay ?? dayjs(serverClock.now()).format(DAY)}
              onChange={(range) => setDraft((d) => ({ ...d, range }))}
              getDayAriaLabel={(day) => dayjs(day).format('D MMMM YYYY')}
            />
            <Group grow>
              <TimeInput
                label="From time"
                value={draft.fromTime}
                onChange={(e) => {
                  const fromTime = e.currentTarget.value;
                  setDraft((d) => ({ ...d, fromTime }));
                }}
              />
              <TimeInput
                label="To time"
                disabled={endDay === null}
                description={endDay === null ? 'No end day: open-ended' : undefined}
                value={draft.toTime}
                onChange={(e) => {
                  const toTime = e.currentTarget.value;
                  setDraft((d) => ({ ...d, toTime }));
                }}
              />
            </Group>
            <Text size="xs" c="dimmed">
              Times in {timeZone}
            </Text>
            {reversed && (
              <Text size="sm" c="red" role="status" id={reversedId}>
                Start must be before end
              </Text>
            )}
            <Group justify="space-between">
              <Button variant="subtle" onClick={() => emit({ from: null, to: null })}>
                Clear
              </Button>
              <Button disabled={!canApply} aria-describedby={reversed ? reversedId : undefined} onClick={() => canApply && emit({ from, to })}>
                Apply
              </Button>
            </Group>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Stack>
  );
}
