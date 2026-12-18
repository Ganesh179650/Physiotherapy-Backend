const express = require('express')
const cors = require('cors')
const fs = require('fs')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 8787
const DATA_FILE = path.join(__dirname, 'data.json')

app.use(cors())
app.use(express.json({ limit: '8mb' })) // headroom for base64 doctor photo

// ---------- seed data (mirrors src/admin/defaults.js) ----------
const seed = {
  clinic: {
    name: 'Apex Physiotherapy',
    tagline: 'Move better. Live stronger.',
    phone: '+1 (555) 234-8890',
    email: 'hello@apexphysio.com',
    address: '128 Wellness Avenue, Suite 300, Portland, OR 97205',
    hours: 'Mon–Fri 7:00–19:00 · Sat 8:00–14:00',
    mapLat: '',
    mapLng: '',
  },
  doctor: {
    name: 'Dr. Amara Osei',
    role: 'Founder & Lead Physiotherapist',
    creds: 'DPT, OCS · 14 years of clinical practice',
    bio: 'Dr. Osei founded Apex after a decade in elite sports medicine. She specialises in complex sports rehabilitation and chronic pain, and personally oversees every treatment plan at the clinic.',
    initials: 'AO',
    color: 'bg-pine-700',
    photo: '',
  },
  services: [
    { icon: 'Bone', title: 'Sports Injury Rehabilitation', desc: 'Evidence-based rehab programs for sprains, strains and overuse injuries — get back to your sport faster and safer.', duration: 60 },
    { icon: 'Activity', title: 'Post-Surgical Recovery', desc: 'Structured recovery plans after orthopaedic surgery to restore mobility, strength and confidence step by step.', duration: 60 },
    { icon: 'Zap', title: 'Chronic Pain Management', desc: 'Long-term relief for back, neck and joint pain using manual therapy, exercise prescription and pain science.', duration: 45 },
    { icon: 'Baby', title: "Women's Health & Pre/Postnatal", desc: 'Specialised care for pelvic floor dysfunction, diastasis recti and prenatal/postnatal recovery.', duration: 45 },
    { icon: 'HeartPulse', title: 'Cardiac & Respiratory Physio', desc: 'Breathing retraining, airway clearance and graded exercise programmes for cardiopulmonary conditions.', duration: 30 },
    { icon: 'Laptop', title: 'Workplace & Ergonomic Care', desc: 'Desk assessments, posture correction and return-to-work programmes for office-related pain and strain.', duration: 30 },
  ],
  stats: [
    { value: 12, suffix: '+', label: 'Years of practice' },
    { value: 8500, suffix: '+', label: 'Patients treated' },
    { value: 96, suffix: '%', label: 'Return-to-activity rate' },
    { value: 1, suffix: '', label: 'Dedicated specialist' },
  ],
  retentionDays: null,
  requests: [],
}

// ---------- JSON file persistence ----------
function load() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return { ...seed, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) }
    }
  } catch (e) {
    console.error('data.json read failed, using seed:', e.message)
  }
  return JSON.parse(JSON.stringify(seed))
}

let db = load()

function save() {
  fs.writeFile(DATA_FILE, JSON.stringify(db, null, 2), (err) => {
    if (err) console.error('data.json write failed:', err.message)
  })
}

// ---------- helpers ----------
function parseSlotTime(t) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t || '')
  if (!m) return null
  let h = Number(m[1]) % 12
  if (/PM/i.test(m[3])) h += 12
  return h * 60 + Number(m[2])
}

function serviceDuration(title) {
  const s = (db.services || []).find((x) => x.title === title)
  return s?.duration || 60
}

function appointmentEndMs(req) {
  const dateMs = Date.parse(`${req.date}T00:00:00`)
  const mins = parseSlotTime(req.time)
  if (Number.isNaN(dateMs) || mins === null) return null
  return dateMs + mins * 60000 + serviceDuration(req.service) * 60000
}

/** Purge requests whose appointment ended more than retentionDays ago. */
function purgeExpired() {
  if (typeof db.retentionDays !== 'number') return
  const cutoff = Date.now() - db.retentionDays * 24 * 60 * 60 * 1000
  const before = db.requests.length
  db.requests = db.requests.filter((r) => {
    const end = appointmentEndMs(r)
    return end === null || end > cutoff
  })
  if (db.requests.length !== before) save()
}

/** True if [time, time+duration) overlaps an accepted booking on the same date. */
function slotAvailable(date, time, serviceTitle, ignoreId) {
  const start = parseSlotTime(time)
  if (start === null) return true
  const end = start + serviceDuration(serviceTitle)
  return !db.requests.some((r) => {
    if (r.status !== 'accepted' || r.date !== date || r.id === ignoreId) return false
    const rs = parseSlotTime(r.time)
    if (rs === null) return false
    const re = rs + serviceDuration(r.service)
    return start < re && rs < end
  })
}

const validStatuses = ['pending', 'accepted', 'declined', 'cancelled']

// ---------- routes ----------
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'apex-physio-backend' }))

/** Full state for clients + admin. */
app.get('/api/state', (req, res) => {
  purgeExpired()
  res.json({
    clinic: db.clinic,
    doctor: db.doctor,
    services: db.services,
    stats: db.stats,
    retentionDays: db.retentionDays ?? null,
    requests: db.requests,
  })
})

/** Create a booking request (client apps). */
app.post('/api/requests', (req, res) => {
  purgeExpired()
  const { name, contact, service, date, time, notes, uid } = req.body || {}
  if (!name || !contact || !service || !date || !time) {
    return res.status(400).json({ error: 'Missing required fields: name, contact, service, date, time' })
  }
  if (!slotAvailable(date, time, service)) {
    return res.status(409).json({ error: 'slot_unavailable', message: 'This time overlaps an existing accepted booking.' })
  }
  const record = {
    id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(name).trim(),
    contact: String(contact).trim(),
    service: String(service),
    date: String(date),
    time: String(time),
    notes: String(notes || '').trim(),
    uid: String(uid || ''),
    status: 'pending',
    createdAt: Date.now(),
  }
  db.requests.unshift(record)
  save()
  res.status(201).json(record)
})

/** Update request status — admin accept/decline/free slot. */
app.patch('/api/requests/:id', (req, res) => {
  purgeExpired()
  const { status } = req.body || {}
  const req_ = db.requests.find((r) => r.id === req.params.id)
  if (!req_) return res.status(404).json({ error: 'Request not found' })
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${validStatuses.join(', ')}` })
  }
  // Guard: don't accept into an occupied slot
  if (status === 'accepted' && !slotAvailable(req_.date, req_.time, req_.service, req_.id)) {
    return res.status(409).json({ error: 'slot_unavailable', message: 'This slot overlaps another accepted booking.' })
  }
  req_.status = status
  save()
  res.json(req_)
})

/** Delete a request record — admin. */
app.delete('/api/requests/:id', (req, res) => {
  const before = db.requests.length
  db.requests = db.requests.filter((r) => r.id !== req.params.id)
  if (db.requests.length === before) return res.status(404).json({ error: 'Request not found' })
  save()
  res.json({ ok: true })
})

/** Admin edits — merge any subset of clinic/doctor/services/stats/retentionDays. */
app.put('/api/content', (req, res) => {
  const body = req.body || {}
  for (const key of ['clinic', 'doctor', 'services', 'stats']) {
    if (body[key] !== undefined) db[key] = body[key]
  }
  if (body.retentionDays !== undefined) db.retentionDays = body.retentionDays
  save()
  res.json({
    clinic: db.clinic,
    doctor: db.doctor,
    services: db.services,
    stats: db.stats,
    retentionDays: db.retentionDays ?? null,
  })
})

app.listen(PORT, () => {
  console.log(`Apex Physio backend listening on :${PORT}`)
})
