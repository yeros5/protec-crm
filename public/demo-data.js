// Builds a realistic, made-up data set for demos. Every record has demo: true,
// so Setup → "Remove demo data" can take it all out again.
// Names, phone numbers (555-01xx) and emails (example.com) are fictional.

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

export function buildDemo(todayStr) {
  const R = rng(20261221);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const int = (a, b) => a + Math.floor(R() * (b - a + 1));
  const [Y, M, D] = todayStr.split("-").map(Number);
  const day = (offset) => { const d = new Date(Y, M - 1, D); d.setDate(d.getDate() + offset); return ymd(d); };
  const iso = (offset, h = 10) => { const d = new Date(Y, M - 1, D, h, int(0, 59)); d.setDate(d.getDate() + offset); return d.toISOString(); };
  let n = 0; const id = (p) => `demo-${p}-${++n}`;
  const out = { techs: [], pricebook: [], customers: [], leads: [], quotes: [], jobs: [], invoices: [], memberships: [], calls: [], messages: [] };
  const add = (col, o) => { out[col].push({ ...o, demo: true }); return o; };

  const techs = [["Marco Ruiz", "Lead installer", "#0b5d63", 32], ["Danny Vang", "Installer", "#1f5fa8", 26], ["Chris Patel", "Service tech", "#6a4c93", 27], ["Sam Ortega", "Installer", "#b86e00", 24]]
    .map(([name, role, color, rate], i) => add("techs", { id: id("tech"), name, role, color, rate, phone: `(559) 555-01${pad(70 + i)}`, skills: i === 0 ? "Hikvision and Axis certified, lift operator" : "Low-voltage, PoE networking" }));

  const pb = [["4MP IP dome camera", "Cameras", 189, 85, 1, 1, 24, 8], ["4MP IP turret camera, night color", "Cameras", 219, 95, 1, 1, 18, 6], ["8MP 4K IP bullet camera", "Cameras", 279, 130, 1, 1, 9, 4], ["4MP PTZ camera, 25x zoom", "Cameras", 649, 340, 1, 0], ["License plate recognition camera", "Cameras", 899, 480, 1, 0], ["8-channel PoE NVR", "Recorders", 389, 180, 1, 1, 4, 2], ["16-channel PoE NVR", "Recorders", 589, 290, 1, 1, 2, 2], ["32-channel NVR", "Recorders", 989, 520, 1, 0], ["4TB surveillance hard drive", "Storage", 129, 75, 1, 1, 7, 3], ["8TB surveillance hard drive", "Storage", 219, 135, 1, 1, 3, 3], ["8-port PoE switch", "Networking", 149, 70, 1, 1, 5, 2], ["Battery backup (UPS) for recorder", "Accessories", 139, 70, 1, 0], ["24 inch viewing monitor", "Accessories", 159, 90, 1, 0], ["Pole or corner mount bracket", "Accessories", 39, 15, 1, 1, 30, 10], ["Cat6 cable run (per drop)", "Cabling", 125, 25, 0, 0], ["Installation labor (per hour)", "Labor", 95, 0, 0, 0], ["Service call / trip charge", "Service", 89, 0, 0, 0], ["Phone remote viewing setup", "Service", 75, 0, 0, 0]]
    .map(([name, cat, price, cost, tx, track, stock, reorder]) => add("pricebook", { id: id("pb"), name, cat, price, cost, taxable: !!tx, track: !!track, stock: stock ?? "", reorder: reorder ?? "", unit: /hour/.test(name) ? "hour" : /drop/.test(name) ? "drop" : "each" }));
  const P = Object.fromEntries(pb.map((p) => [p.name, p]));
  const line = (name, qty) => ({ name, qty, price: P[name].price, taxable: P[name].taxable, cost: P[name].cost });

  const streets = ["N Blackstone Ave", "W Shaw Ave", "E Herndon Ave", "N Cedar Ave", "W Olive Ave", "N Palm Ave", "E Kings Canyon Rd", "N First St", "W Bullard Ave", "E Shields Ave", "N Fresno St", "S Chestnut Ave", "W Clinton Ave", "N West Ave", "E Ashlan Ave"];
  const cities = ["Fresno, CA 93704", "Fresno, CA 93711", "Fresno, CA 93710", "Fresno, CA 93726", "Clovis, CA 93612", "Fresno, CA 93722", "Fresno, CA 93727"];
  const addr = () => `${int(1100, 7900)} ${pick(streets)}, ${pick(cities)}`;
  const people = ["Maria Lopez", "James Chen", "Robert Singh", "Linda Nguyen", "Carlos Mendoza", "Susan Park", "David Her", "Angela Torres", "Brian Kowalski", "Patricia Moua", "Kevin Sandhu", "Rosa Delgado", "Tom Avakian", "Jennifer Lee", "Mike Thao", "Laura Bettencourt", "Steve Yang", "Nancy Gill", "Paul Martinez", "Grace Kim", "Hector Ramirez", "Diane Fong", "Raj Dhillon", "Erin Walsh", "Victor Cruz", "Helen Xiong", "Mark Ohanian", "Teresa Silva", "Gary Lor", "Amy Brar"];
  let pi = 0; const person = () => people[pi++ % people.length];
  let ph = 0; const phone = () => `(559) 555-01${pad(ph++ % 70)}`;
  const email = (name) => name.toLowerCase().split(" ")[0] + "@example.com";
  const sources = ["Website form", "Phone call", "Referral", "Google", "Yelp", "Repeat customer"];

  const bizNames = ["Valley Fresh Produce", "Blackstone Auto Repair", "Sierra Vista Dental", "Tower District Coffee", "Kings River Storage", "Shaw Ave Liquor & Market", "Clovis Hills Church", "Riverpark Fitness", "Central Valley Ag Supply", "Fig Garden Pharmacy", "Herndon Self Storage", "Olive Ave Laundromat", "Golden State Trucking", "Fresno Tire Center", "Cedar Ave Mini Mart", "Palm Bluffs Medical Plaza", "San Joaquin Pallet Co.", "Bullard Ave Veterinary"];
  const homes = ["Garcia residence", "Thompson residence", "Vang residence", "Hernandez residence"];
  const nvrs = ["Hikvision DS-7616NI-K2/16P", "Hikvision DS-7608NI-K2/8P", "Dahua NVR5232-16P-4KS2E", "Uniview NVR302-16S-P16"];
  const camModels = ["Hikvision DS-2CD2347G2-LU", "Hikvision DS-2CD2386G2-IU", "Dahua IPC-HDW3549H-AS-PV", "Uniview IPC3614SB-ADF28KM-I0"];

  const customers = [...bizNames, ...homes].map((business, i) => {
    const name = person();
    const installed = day(-int(60, 1000));
    const cams = i >= bizNames.length ? int(4, 8) : int(6, 24);
    const [iy, im, idd] = installed.split("-").map(Number);
    const warranty = ymd(new Date(iy + 3, im - 1, idd));
    const eq = [{ type: "NVR / DVR", model: pick(nvrs), serial: "NVR" + int(100000, 999999), loc: "Office closet", warranty, qty: 1 },
      { type: "Camera", model: pick(camModels), serial: "", loc: "Exterior", warranty, qty: Math.ceil(cams * 0.6) },
      { type: "Camera", model: pick(camModels), serial: "", loc: "Interior", warranty, qty: Math.floor(cams * 0.4) },
      { type: "Hard drive", model: "WD Purple 8TB", serial: "WD" + int(1000000, 9999999), loc: "In recorder", warranty, qty: 1 }];
    return add("customers", { id: id("cust"), name, business: i >= bizNames.length ? "" : business, ...(i >= bizNames.length ? { name: business.replace(" residence", "") === business ? name : `${name.split(" ")[0]} ${business.split(" ")[0]}` } : {}),
      phone: phone(), email: email(name), address: addr(), source: pick(sources), installDate: installed, warranty, nvr: eq[0].model, remote: "Hik-Connect app",
      gate: i % 4 === 0 ? `Gate code ${int(1000, 9999)}, ask for ${name.split(" ")[0]}` : "", eq, created: iso(-int(60, 1000)), notes: "" });
  });

  // Memberships for about half the customers
  const plans = [["Basic care", 240, 1], ["Premium care", 420, 2], ["Premium + remote health checks", 600, 2]];
  customers.filter((_, i) => i % 2 === 0).slice(0, 9).forEach((c, i) => {
    const [plan, price, visits] = plans[i % 3];
    const start = day(-int(30, 330));
    const [sy, sm, sd] = start.split("-").map(Number);
    const end = ymd(new Date(sy + 1, sm - 1, sd));
    const used = visits === 2 && i % 2 ? 1 : 0;
    const next = i < 3 ? day(int(-6, 12)) : day(int(15, 160));
    add("memberships", { id: id("mem"), customer: c.id, plan, price, visits, used, billing: "Annual", start, end, nextVisit: next, status: "Active", autoRenew: true });
  });

  // Past work: completed jobs with invoices over the last ~6 months
  let jobNo = 1001, invNo = 5001, quoteNo = 2001;
  const methods = ["Card", "Check", "Check", "ACH / Zelle", "Card", "Cash"];
  const pastWork = (c, offset, kind) => {
    const t = techs[int(0, 3)];
    let items, title, type, hours;
    if (kind === "install") {
      const n = int(4, 16), big = n > 8;
      items = [line(big ? "8MP 4K IP bullet camera" : "4MP IP turret camera, night color", Math.ceil(n / 2)), line("4MP IP dome camera", Math.floor(n / 2)), line(big ? "16-channel PoE NVR" : "8-channel PoE NVR", 1), line(big ? "8TB surveillance hard drive" : "4TB surveillance hard drive", 1), line("Cat6 cable run (per drop)", n), line("Installation labor (per hour)", int(6, 14)), line("Phone remote viewing setup", 1)];
      title = `Install ${n} cameras`; type = "Install"; hours = int(6, 10);
    } else if (kind === "repair") {
      items = [line("Service call / trip charge", 1), line(pick(["4MP IP dome camera", "4TB surveillance hard drive", "8-port PoE switch"]), 1), line("Installation labor (per hour)", int(1, 3))];
      title = pick(["Camera offline, replace", "Recorder not recording", "Replace failed hard drive", "Fix remote viewing"]); type = "Repair"; hours = int(1, 3);
    } else {
      items = [line("4MP IP dome camera", int(1, 3)), line("Cat6 cable run (per drop)", int(1, 3)), line("Installation labor (per hour)", int(2, 4))];
      title = "Add cameras to parking lot"; type = "Install"; hours = int(2, 4);
    }
    const date = day(offset);
    const clockIn = `${date}T0${int(7, 9)}:${pad(int(0, 59))}`;
    const job = add("jobs", { id: id("job"), number: jobNo++, customer: c.id, type, title, priority: "Normal", date, time: pick(["8–10 AM", "10–12 PM", "12–2 PM"]), duration: hours, techId: t.id, status: "Done", clockIn, clockOut: `${date}T${pad(Math.min(18, 8 + hours))}:${pad(int(0, 59))}`, summary: `${title}. Tested all cameras and remote viewing with the customer.` });
    const sub = items.reduce((a, i) => a + i.qty * i.price, 0), tax = items.filter((i) => i.taxable).reduce((a, i) => a + i.qty * i.price, 0) * 0.0835;
    const total = Math.round((sub + tax) * 100) / 100;
    const due = day(offset + 30);
    const age = -offset;
    let payments = [];
    if (age > 45 || (age > 10 && R() < 0.75)) payments = [{ id: id("pay"), amount: total, method: pick(methods), ref: "", date: day(offset + int(0, 20)) }];
    else if (R() < 0.4) payments = [{ id: id("pay"), amount: Math.round(total * 0.5 * 100) / 100, method: "Check", ref: "Deposit", date }];
    add("invoices", { id: id("inv"), number: invNo++, customer: c.id, job: job.id, date, due, items, taxable: true, payments, notes: "Includes Gold Star extended warranty and lifetime tech support.", stocked: true });
  };
  customers.forEach((c, i) => { if (i < 14) pastWork(c, -int(5, 175), i % 3 === 0 ? "install" : i % 3 === 1 ? "repair" : "add"); });
  for (let k = 0; k < 16; k++) pastWork(pick(customers), -int(3, 170), pick(["install", "repair", "repair", "add"]));
  // Two overdue invoices for the aging report
  for (const off of [-48, -75]) {
    const c = pick(customers);
    const items = [line("Service call / trip charge", 1), line("Installation labor (per hour)", 2), line("4MP IP dome camera", 2)];
    add("invoices", { id: id("inv"), number: invNo++, customer: c.id, date: day(off), due: day(off + 30), items, taxable: true, payments: [], notes: "" });
  }

  // Leads in every pipeline stage
  const leadData = [["New lead", "Website form", 8, 0], ["New lead", "Google", 4, 0], ["New lead", "Phone call", 12, 1], ["Site walk", "Referral", 16, 2], ["Site walk", "Website form", 6, -1], ["Estimate sent", "Yelp", 10, 3], ["Estimate sent", "Website form", 24, 1], ["Estimate sent", "Referral", 6, -2], ["Won", "Phone call", 8, 0], ["Lost", "Google", 4, 0]];
  const leadBiz = ["Hanford Feed & Grain", "Selma Truck Wash", "Woodward Park Dental", "Madera Ranch Supply", "Fresno Glass & Mirror", "Sunnyside Tacos", "Northwest Church of Fresno", "Pinedale Auto Body", "Belmont Ave Smoke Shop", "Copper River Salon"];
  const leads = leadData.map(([stage, source, cams, fu], i) => { const name = person(); return add("leads", { id: id("lead"), name, business: leadBiz[i], phone: phone(), email: email(name), address: addr(), stage, source, cams, value: cams * 420, followUp: stage === "Won" || stage === "Lost" ? "" : day(fu), notes: pick(["Break-ins at the back lot twice this year. Wants night color cameras.", "Needs to see cameras on phone. Old DVR system is failing.", "Insurance company asked for cameras on all entrances.", "Wants license plate camera at the gate."]), created: iso(-int(1, 30)) }); });

  // Estimates with good / better / best options
  const opt = (name, cams, nvr) => ({ name, items: [line("4MP IP turret camera, night color", cams), line(nvr, 1), line(nvr.includes("16") ? "8TB surveillance hard drive" : "4TB surveillance hard drive", 1), line("Cat6 cable run (per drop)", cams), line("Installation labor (per hour)", Math.ceil(cams * 0.9)), line("Phone remote viewing setup", 1)] });
  const gbb = (cams) => [opt("Good", Math.max(4, cams - 4), "8-channel PoE NVR"), opt("Better", cams, cams > 8 ? "16-channel PoE NVR" : "8-channel PoE NVR"), { ...opt("Best", cams + 2, "16-channel PoE NVR"), items: [...opt("Best", cams + 2, "16-channel PoE NVR").items, line("8MP 4K IP bullet camera", 2), line("Battery backup (UPS) for recorder", 1)] }];
  leads.filter((l) => l.stage === "Estimate sent" || l.stage === "Won" || l.stage === "Lost").forEach((l, i) => {
    const status = l.stage === "Won" ? "Accepted" : l.stage === "Lost" ? "Declined" : "Sent";
    add("quotes", { id: id("q"), number: quoteNo++, title: "Security camera system", customer: l.id, date: day(-int(2, 20)), status, chosen: status === "Accepted" ? 1 : undefined, recommended: 1, followUp: day(int(-1, 3)), taxable: true, options: gbb(l.cams), notes: "Includes Gold Star extended warranty, phone remote viewing setup and lifetime tech support." });
  });
  customers.slice(0, 3).forEach((c, i) => add("quotes", { id: id("q"), number: quoteNo++, title: i === 0 ? "Add 4 cameras to warehouse" : i === 1 ? "Upgrade to 4K cameras" : "License plate camera at gate", customer: c.id, date: day(-int(1, 10)), status: i === 2 ? "Draft" : "Sent", recommended: 0, followUp: day(i), taxable: true, options: [{ name: "Option", items: i === 2 ? [line("License plate recognition camera", 1), line("Pole or corner mount bracket", 1), line("Cat6 cable run (per drop)", 1), line("Installation labor (per hour)", 3)] : [line(i ? "8MP 4K IP bullet camera" : "4MP IP dome camera", 4), line("Cat6 cable run (per drop)", 4), line("Installation labor (per hour)", 4)] }], notes: "" }));

  // This week's board
  const windows = ["8–10 AM", "10–12 PM", "12–2 PM", "2–4 PM"];
  const upcoming = [[0, 0, "Install 12 cameras", "Install", "Working"], [0, 1, "Camera offline, replace", "Repair", "Dispatched"], [0, 2, "Maintenance visit: Premium care", "Maintenance visit", "Scheduled"], [0, 3, "Add 2 cameras to loading dock", "Install", "Scheduled"],
    [1, 0, "Install 8 cameras", "Install", "Scheduled"], [1, 2, "Replace failed hard drive", "Repair", "Scheduled"], [1, 3, "Site walk", "Site walk", "Scheduled"], [2, 1, "Install 6 cameras", "Install", "Scheduled"], [2, 2, "Maintenance visit: Basic care", "Maintenance visit", "Scheduled"], [3, 0, "Install 16 cameras, day 1", "Install", "Scheduled"], [4, 0, "Install 16 cameras, day 2", "Install", "Scheduled"], [4, 3, "Fix remote viewing", "Service call", "Scheduled"]];
  upcoming.forEach(([off, ti, title, type, status], k) => {
    const c = type === "Site walk" ? leads[3] : customers[(k * 5) % customers.length];
    add("jobs", { id: id("job"), number: jobNo++, customer: c.id, type, title, priority: k === 1 ? "High" : "Normal", date: day(off), time: windows[k % 4], duration: type === "Install" ? 6 : 2, techId: techs[ti].id, status, ...(status === "Working" ? { clockIn: `${day(0)}T08:05` } : {}), ...(k === 0 || k === 4 ? { confirmedAt: iso(-1) } : {}), notes: "" });
  });
  [["Install: Security camera system (Better)", leads[8], "Normal"], ["Camera knocked down by forklift", customers[2], "Emergency"], ["Move 2 cameras after remodel", customers[7], "Normal"]].forEach(([title, c, priority]) =>
    add("jobs", { id: id("job"), number: jobNo++, customer: c.id, type: title.startsWith("Install") ? "Install" : "Service call", title, priority, date: "", status: "Unscheduled", duration: 3, techId: "", notes: "" }));

  // Recent calls and texts
  for (let k = 0; k < 26; k++) { const c = pick([...customers, ...leads]); add("calls", { id: id("call"), at: iso(-int(0, 25), int(8, 17)), name: c.business || c.name, phone: c.phone, reason: pick(["Install", "Service call", "Repair", "Site walk"]), source: pick(sources), booked: R() < 0.7, customer: c.id }); }
  const c0 = customers[0];
  add("messages", { id: id("msg"), at: iso(-1, 15), channel: "sms", direction: "out", to: c0.phone, customer: c0.id, kind: "confirm", status: "delivered", user: "Office", body: `Hi ${c0.name.split(" ")[0]}, this is Protec Security. You're booked for today between 8–10 AM. Reply C to confirm or call us to reschedule.` });
  add("messages", { id: id("msg"), at: iso(-1, 16), channel: "sms", direction: "in", from: c0.phone, customer: c0.id, status: "received", body: "C" });
  const c2 = customers[5];
  add("messages", { id: id("msg"), at: iso(0, 9), channel: "sms", direction: "in", from: c2.phone, customer: c2.id, status: "received", unread: true, body: "Hi, camera 3 by the back door is showing no video since last night. Can someone come out?" });
  return out;
}
