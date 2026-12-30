// Short lessons, learned by doing. A step points at one control and moves on once it has been used.
// The first lesson opens for new players. The others are suggested one at a time, after some playing.
const pace = { changes: 12, wait: 120000, settle: 900, quiet: 1500, end: 12000 }
const lessonStore = 'beatfarmer.lessons'
const progress = { done: [], passed: [], used: {}, changes: 0, since: 0, misses: 0, off: false }
let lesson = null,
  lessonSteps = [],
  stepAt = 0,
  offer = null,
  begun = false,
  moving = 0,
  doneFrom = null,
  offering = 0,
  ignored = 0,
  pressing = false,
  gap = null

const plays = (parts) => Object.keys(state).some((k) => isEvent(k) && state[k] && parts.includes(k[0]) && timeOf(k) < total())
const lastBar = () => $('strip').querySelector('.barHead[data-bar="' + (state.bars - 1) + '"]')
// An empty step in view for the first hit, the hi-hat's if it has one. It stays put until it is filled.
function emptyStep() {
  const free = (b) => b.isConnected && b.getAttribute('aria-pressed') === 'false'
  if (gap && free(gap)) return gap
  const from = Math.ceil(view / quant()),
    to = Math.floor((view + viewTicks(1)) / quant())
  for (const row of ['d2', 'd1', 'd3', 'd0']) {
    gap = rowData.get(row)?.cells.slice(from, to).find(free)
    if (gap) return gap
  }
  return $('hits')
}
const keysHere = matchMedia('(hover: hover) and (pointer: fine)')
// `does` is what finishes a step. `past` skips one that is already so. `tab` leads there when its part is hidden.
const lessons = [
  {
    id: 'first',
    name: 'Make your first beat',
    about: 'From nothing to a full loop',
    steps: () => [
      plays('dcn')
        ? { at: () => $('play'), does: 'play', past: () => running, text: () => ['Tap Play', guest ? 'Someone shared this beat with you.' : 'Hear what’s here already.'] }
        : {
            at: () => $('newBeat'),
            does: ['beat', 'groove'],
            text: () => ['Tap New beat', 'Drums, chords and a melody start playing.'],
          },
      {
        at: emptyStep,
        tab: 'drums',
        does: 'step',
        text: () => ['Add a hit', 'Tap an empty square. Tap it again to take it out.'],
      },
      ...(state.bars > 16
        ? []
        : [
            {
              at: () => $('duplicate'),
              does: 'duplicate',
              text: () => ['Tap Duplicate', pick ? 'You get another copy of the picked bars.' : 'Your loop gets twice as long.'],
            },
            {
              at: () => $('vary'),
              does: 'vary',
              text: () => ['Tap Vary', pick ? 'Only the new half changes.' : 'Every bar changes a little.'],
            },
          ]),
    ],
    end: ['That’s a beat', 'Keep playing. Undo takes back anything you don’t like.'],
  },
  {
    id: 'chords',
    name: 'Change the chords',
    about: 'Swap the progression under your beat',
    skill: 'progression',
    part: 'chords',
    fits: () => plays('dcn'),
    steps: () => [
      {
        at: () => $('progressions'),
        tab: 'chords',
        does: 'progression',
        text: () => ['Pick a progression', pick ? 'It fills the bars you picked.' : 'It fills the whole loop.'],
      },
    ],
    end: ['New chords', 'Undo brings the old ones back.'],
  },
  {
    id: 'loop',
    name: 'Loop one bar',
    about: 'Hear one spot on repeat while you work on it',
    skill: 'loopThese',
    fits: () => state.bars > 1 && plays('dcn'),
    steps: () => [
      { at: () => $('strip'), does: 'pick', past: () => !!pick, text: () => ['Tap a bar number', 'That picks the bar.'] },
      {
        at: () => $('loopThese'),
        does: 'loopThese',
        past: () => loopOn,
        text: () => ['Tap Loop these', 'Playback stays on the bars you picked.'],
      },
    ],
    end: ['It’s looping', 'Tap Loop these again to hear the whole song.'],
  },
  {
    id: 'fill',
    name: 'Add a fill',
    about: 'A few extra hits before the loop starts over',
    skill: 'fill',
    part: 'drums',
    fits: () => plays('d'),
    steps: () => [
      {
        at: lastBar,
        does: 'pick',
        past: () => pick?.to === state.bars,
        ok: () => pick?.to === state.bars,
        text: () => ['Tap bar ' + state.bars, 'Fills work best in the last bar.'],
      },
      {
        at: () => $('fill'),
        tab: 'drums',
        does: 'fill',
        text: () => ['Tap Add a fill', 'Extra hits lead back to bar 1.'],
      },
    ],
    end: ['Nice turn', 'Try one every four or eight bars.'],
  },
  {
    id: 'live',
    name: 'Play it live',
    about: 'Record drums with your own timing',
    skill: 'recorded',
    part: 'drums',
    fits: () => true,
    steps: () => [
      {
        at: () => $('pads'),
        tab: 'drums',
        does: 'strike',
        text: () => [keysHere.matches ? 'Press A, S, D and F' : 'Tap the drum names', 'Each one plays a drum.'],
      },
      {
        at: () => $('record'),
        does: 'record',
        past: () => recording,
        text: () => ['Tap Record', running ? 'Then play along.' : 'Four clicks count you in. Then play along.'],
      },
      {
        at: () => $('play'),
        does: 'recorded',
        past: () => !recording,
        text: () => ['Tap Stop', 'Whenever you’ve played enough.'],
      },
    ],
    end: ['That’s a take', 'What you played is on the grid. One Undo removes all of it.'],
  },
  {
    id: 'tune',
    name: 'Write a melody',
    about: 'Place notes and move them around',
    skill: 'note',
    part: 'melody',
    fits: () => true,
    steps: () => [
      {
        at: () => $('roll'),
        tab: 'melody',
        does: 'note',
        text: () => ['Tap a square', 'It adds a note. Drag right to hold it longer.'],
      },
      {
        at: () => $('roll'),
        tab: 'melody',
        does: ['move', 'remove'],
        text: () => ['Drag a note up or down', 'Or tap it to take it out.'],
      },
    ],
    end: ['That’s a tune', 'Change the key and it moves along.'],
  },
  {
    id: 'feel',
    name: 'Set the feel',
    about: 'Swing and key',
    skill: 'swing',
    fits: () => plays('dcn'),
    steps: () => [
      { at: () => $('swing').parentElement, does: 'swing', text: () => ['Drag Swing to the right', 'The beat loosens up.'] },
      { at: () => $('key'), does: 'key', text: () => ['Pick another key', 'Chords and melody move together.'] },
    ],
    end: ['Feels different', 'Press Tap in time to set the tempo by hand.'],
  },
  {
    id: 'synth',
    name: 'Shape the sound',
    about: 'Bend the waves behind your notes',
    skill: 'wave',
    part: 'synth',
    fits: () => plays('cn'),
    steps: () => [
      { at: () => $('patches'), tab: 'synth', does: 'patch', text: () => ['Pick a sound', 'You can change it from there.'] },
      {
        at: () => $('waveView'),
        tab: 'synth',
        does: 'wave',
        text: () => ['Drag the wave up or down', 'Listen to the tone change.'],
      },
    ],
    end: ['Your own sound', 'More controls has the envelopes and filter.'],
  },
]
const known = (l) => progress.done.includes(l.id) || !!progress.used[l.skill]

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(lessonStore))
    for (const k in progress) if (typeof saved?.[k] === typeof progress[k]) progress[k] = saved[k]
  } catch {}
}
function saveProgress() {
  // Without storage the lessons still work, for this visit.
  try {
    localStorage.setItem(lessonStore, JSON.stringify(progress))
  } catch {}
}

// Every action worth learning reports here by name.
function did(name) {
  if (name === 'change') progress.changes++
  else progress.used[name] = 1
  saveProgress()
  const s = lesson && lessonSteps[stepAt]
  if (moving || (s && [s.does].flat().includes(name) && (!s.ok || s.ok()))) stepDone()
  if (offer && name === 'change' && ++ignored >= 5) dropOffer()
  if (!lesson) offerSoon()
}
const lessonOnGrid = () => !!lesson && !!lessonSteps[stepAt]?.at().closest('#hits, #roll')
const busyHands = () => pressing || !!gesture || !!slider || !!waveDrag || held.size > 0
// The next step waits until the hands are off, so nothing changes under a tap.
function stepDone() {
  if (!moving) doneFrom = document.activeElement
  clearTimeout(moving)
  moving = setTimeout(() => {
    if (busyHands()) return stepDone()
    // The keyboard is taken along, unless it has already gone somewhere else.
    const byKeys = document.activeElement === doneFrom && doneFrom.matches(':focus-visible')
    moving = 0
    stepAt++
    showStep()
    if (byKeys) focusTarget()
  }, pace.settle)
  drawDots()
}
function startLesson(id, focus) {
  clearTimeout(moving)
  clearTimeout(offering)
  moving = 0
  offer = null
  lesson = lessons.find((l) => l.id === id)
  lessonSteps = lesson.steps()
  stepAt = 0
  gap = null
  showStep()
  if (focus) focusTarget()
}
// Someone on the keyboard is taken to the control instead of having to look for it.
function focusTarget() {
  const el = lesson && spotFor(lessonSteps[stepAt]).el
  if (!el) return
  if (el.matches('.step')) return focusStep(el.parentElement.dataset.row, +el.dataset.t)
  const stop = 'button:not(:disabled,[tabindex="-1"]),input,select,canvas'
  ;(el.matches(stop) ? el : el.querySelector(stop))?.focus({ preventScroll: true })
}
function showStep() {
  while (lessonSteps[stepAt]?.past?.()) stepAt++
  if (stepAt >= lessonSteps.length) return finishLesson()
  card('', '', 'Skip', '')
  placeCard(true)
}
function finishLesson() {
  const { id, end } = lesson
  if (!progress.done.includes(id)) progress.done.push(id)
  progress.misses = 0
  rest()
  card(...end, '', 'Got it')
  dock()
  clearTimeout(moving)
  moving = 0
  const leave = () => {
    if (lesson || offer || $('coach').hidden) return
    if ($('coach').matches(':hover, :focus-within')) setTimeout(leave, 2000)
    else closeCard()
  }
  setTimeout(leave, pace.end)
}
// A message takes the place of a card that has nothing to point at.
function makeRoom() {
  if (lesson || $('coach').hidden) return
  offer = null
  closeCard()
}
// Leaving a lesson retires it. It stays in the list for anyone who wants it.
function leaveLesson() {
  if (!lesson) return
  if (!progress.passed.includes(lesson.id)) progress.passed.push(lesson.id)
  rest()
  closeCard()
  notice('Find it again under Lessons')
}
function rest() {
  lesson = null
  clearTimeout(moving)
  moving = 0
  progress.since = Date.now()
  progress.changes = 0
  saveProgress()
  drawLessons()
}

function offerSoon() {
  clearTimeout(offering)
  if (begun) offering = setTimeout(makeOffer, pace.quiet)
}
function nextLesson() {
  const open = lessons.filter((l) => l.skill && !known(l) && !progress.passed.includes(l.id) && l.fits())
  // Drums is where everyone starts, so being there says nothing about what to show next.
  return open.find((l) => l.part === tab && tab !== 'drums') || open[0]
}
function makeOffer() {
  if (lesson || offer || progress.off || progress.changes < pace.changes) return
  if (Date.now() - progress.since < pace.wait) return
  // Wait for a quiet moment rather than interrupt one.
  if (!ready || busyHands() || recording || document.hidden || !$('toast').hidden || !$('coach').hidden || !$('lessons').hidden)
    return offerSoon()
  const next = nextLesson()
  if (!next) return
  offer = next
  ignored = 0
  card(next.name, next.about + '.', 'Not now', 'Show me')
  dock()
}
// Someone who works on past a suggestion has answered it too, but has not asked for quiet.
function dropOffer() {
  progress.passed.push(offer.id)
  offer = null
  rest()
  closeCard()
}
function declineOffer() {
  progress.misses++
  dropOffer()
  if (progress.misses < 2) return
  progress.off = true
  saveProgress()
  drawLessons()
  notice('No more suggestions · Lessons has them all')
}

// The card, and the ring around what it is talking about.
function card(title, text, skip, go) {
  $('coachTitle').textContent = title
  $('coachText').textContent = text
  $('coachSkip').textContent = skip
  $('coachGo').textContent = go
  $('coachSkip').hidden = !skip
  $('coachGo').hidden = !go
  $('coach').hidden = false
  drawDots()
}
function closeCard() {
  // Keyboard focus must not fall off the page with the card.
  if ($('coach').contains(document.activeElement)) $('learn').focus({ preventScroll: true })
  $('coach').hidden = $('spot').hidden = true
}
function say(text) {
  if ($('coachSay').textContent !== text) $('coachSay').textContent = text
}
function drawDots() {
  const n = lesson ? lessonSteps.length : 0
  $('coachDots').hidden = n < 2
  $('coachDots').innerHTML = lessonSteps
    .map((_, i) => '<i' + (i < stepAt + !!moving ? ' class="on"' : i === stepAt ? ' class="now"' : '') + '></i>')
    .join('')
  $('coachDots').setAttribute('aria-label', 'Step ' + (stepAt + 1) + ' of ' + n)
}
function dock() {
  $('spot').hidden = true
  $('coach').className = 'docked'
  $('coach').style.left = $('coach').style.top = ''
  say($('coachTitle').textContent + '. ' + $('coachText').textContent)
}
function spotFor(s) {
  const el = s.at()
  return el?.getClientRects().length ? { el } : { el: $('tab-' + s.tab), tab: s.tab }
}
// The part of the window between the bars that stay on screen.
function openSpace() {
  const bar = phone.matches ? document.querySelector('.transport') : document.querySelector('.deck')
  const top = Math.max(0, bar.getBoundingClientRect().bottom)
  return [top, phone.matches ? $('tabs').getBoundingClientRect().top : innerHeight]
}
const stays = (el) => el.closest(phone.matches ? '.transport, #tabs' : '.deck')
function placeCard(fresh) {
  const s = lesson && lessonSteps[stepAt]
  if (!s) return
  const { el, tab: via } = spotFor(s)
  // Its control can leave the screen in the moment after it was used.
  if (!el) return void ($('spot').hidden = true)
  const [title, text] = via ? ['Open ' + partLabel(via), ''] : s.text(),
    coach = $('coach')
  if ($('coachTitle').textContent !== title || $('coachText').textContent !== text) {
    fresh = true
    $('coachTitle').textContent = title
    $('coachText').textContent = text
  }
  if (fresh) {
    say((lessonSteps.length > 1 ? 'Step ' + (stepAt + 1) + ' of ' + lessonSteps.length + '. ' : '') + title + '. ' + text)
    glide(true)
  }
  const gap = 16,
    edge = 12,
    across = document.documentElement.clientWidth,
    { offsetWidth: w, offsetHeight: h } = coach
  let r = el.getBoundingClientRect()
  let [top, bottom] = openSpace()
  if (fresh && !stays(el)) {
    const free = bottom - top,
      need = r.height + gap + h + edge
    const seen = r.top >= top && r.bottom <= bottom && r.left >= 0 && r.right <= across
    const fits = bottom - r.bottom >= gap + h + edge || r.top - top >= gap + h + edge
    if (r.left < 0 || r.right > across) el.scrollIntoView({ block: 'nearest', inline: 'center' })
    if (!seen || !fits) {
      glide(false)
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
      scrollBy({ top: r.top - top - Math.max(edge, (free - need) / 2), behavior: calm ? 'instant' : 'smooth' })
    }
    r = el.getBoundingClientRect()
    ;[top, bottom] = openSpace()
  }
  if (stays(el)) [top, bottom] = phone.matches && el.closest('#tabs') ? [top, innerHeight] : [0, bottom]
  const below = r.bottom + gap,
    above = r.top - gap - h
  const under = below + h + edge <= bottom || above < top + edge
  const x = clamp(r.left + r.width / 2 - w / 2, edge, across - w - edge)
  const y = clamp(under ? below : above, Math.min(top, bottom - h) + edge, bottom - h - edge)
  coach.className = under ? 'under' : 'over'
  coach.style.left = x + 'px'
  coach.style.top = y + 'px'
  coach.style.setProperty('--tip', clamp(r.left + r.width / 2 - x, 20, w - 20) + 'px')
  coach.classList.toggle('apart', under ? y !== below : y !== above)
  const spot = $('spot'),
    out = 5
  spot.hidden = r.bottom < top || r.top > bottom
  spot.classList.toggle('front', !!stays(el))
  spot.style.left = r.left - out + 'px'
  spot.style.top = r.top - out + 'px'
  spot.style.width = r.width + 2 * out + 'px'
  spot.style.height = r.height + 2 * out + 'px'
}
const partLabel = (name) => name[0].toUpperCase() + name.slice(1)
// The ring slides to the next control, but it sticks to its own while the page scrolls.
function glide(on) {
  for (const id of ['coach', 'spot']) $(id).toggleAttribute('data-glide', on)
}

function drawLessons() {
  ;[...$('lessonList').children].forEach((b, i) => {
    const yes = known(lessons[i])
    b.classList.toggle('done', yes)
    b.setAttribute('aria-label', lessons[i].name + '. ' + lessons[i].about + (yes ? '. Done' : ''))
  })
  $('suggest').setAttribute('aria-checked', !progress.off)
}
function openPanel(name) {
  for (const [id, b] of [
    ['shortcuts', 'help'],
    ['lessons', 'learn'],
  ]) {
    $(id).hidden = id !== name || !$(id).hidden
    $(b).setAttribute('aria-expanded', !$(id).hidden)
  }
  if (!$('lessons').hidden) drawLessons()
  placeCard()
}
function renderLessons() {
  if (!ready) return
  if (!begun) {
    begun = true
    if (!known(lessons[0]) && !progress.passed.includes('first')) startLesson('first')
  } else placeCard()
}
function initLessons() {
  loadProgress()
  for (const l of lessons) {
    const b = button('lessonList', l.name, '', 'row lesson')
    b.innerHTML = '<span>' + l.name + '<small>' + l.about + '</small></span>' + svg('M5 12.5l4.5 4.5L19 7.5')
    b.onclick = () => {
      openPanel()
      startLesson(l.id, true)
    }
  }
  $('learn').onclick = () => openPanel('lessons')
  $('help').onclick = () => openPanel('shortcuts')
  $('suggest').onclick = () => {
    progress.off = !progress.off
    progress.misses = 0
    saveProgress()
    drawLessons()
  }
  $('coachSkip').onclick = () => (lesson ? leaveLesson() : declineOffer())
  $('coachGo').onclick = () => (offer ? startLesson(offer.id, true) : closeCard())
  addEventListener('pointerdown', () => (pressing = true), true)
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (pressing = false), true)
  addEventListener(
    'scroll',
    () => {
      if (!lesson) return
      glide(false)
      placeCard()
    },
    { capture: true, passive: true },
  )
  addEventListener('resize', () => placeCard())
  new ResizeObserver(() => placeCard()).observe(document.body)
  document.fonts.ready.then(() => placeCard())
}
