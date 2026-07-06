# Report-worthiness rules (evolve these over time)

These rules define the bar for sending the user a report. When they conflict with the hard constraints in the system prompt, the system prompt wins.

## Meets the bar
- Anything the diff agent tagged `noteworthy` that is still relevant (releases, security items, substantive page changes, major announcements).
- A cluster of related `routine` items that together indicate a trend worth flagging (e.g. a burst of issues about the same breakage).

## Does not meet the bar
- Only `routine` and `noise` items with no pattern among them.
- Items already covered in the previous report with no material development.

## Style
- Lead with the single most important item.
- Prefer one tight paragraph over three loose bullets; cut anything that does not change what the reader knows or does.
- Neutral, concrete tone. No hype, no filler like "in this period we observed".
