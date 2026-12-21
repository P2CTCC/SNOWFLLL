// ===== Mobile menu =====
const burger = document.getElementById("burger");
const nav = document.getElementById("nav");

burger.addEventListener("click", () => {
  burger.classList.toggle("open");
  nav.classList.toggle("open");
});

// Close the menu after a link click
nav.querySelectorAll(".nav__link").forEach((link) => {
  link.addEventListener("click", () => {
    burger.classList.remove("open");
    nav.classList.remove("open");
  });
});

// ===== Header background on scroll =====
const header = document.getElementById("header");

const onScroll = () => {
  header.classList.toggle("scrolled", window.scrollY > 10);
  highlightNav();
};

window.addEventListener("scroll", onScroll);

// ===== Active section highlight =====
const sections = document.querySelectorAll("main section[id]");
const navLinks = document.querySelectorAll(".nav__link");

function highlightNav() {
  const pos = window.scrollY + 120;
  let current = "home";

  sections.forEach((section) => {
    if (section.offsetTop <= pos) {
      current = section.id;
    }
  });

  navLinks.forEach((link) => {
    link.classList.toggle("active", link.getAttribute("href") === "#" + current);
  });
}

// ===== Fade-in on scroll =====
const revealTargets = document.querySelectorAll(
  ".section__title, .section__subtitle, .about__text, .map-card, .project, .widget, .hero__text, .hero__photo"
);

revealTargets.forEach((el) => el.classList.add("reveal"));

const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.12 }
);

revealTargets.forEach((el) => observer.observe(el));

// Safety net: if the observer did not fire, show all content
setTimeout(() => {
  revealTargets.forEach((el) => el.classList.add("visible"));
}, 1200);

// ===== Live contact widgets =====

function setWidgetLink(widget, href) {
  const link = widget.querySelector(".widget__link");
  if (link && href) link.href = href;
}

/* ---------- Discord (live data from Lanyard: api.lanyard.rest) ---------- */
function initDiscordWidget(widget) {
  const userId = (widget.dataset.userId || "").trim();
  const body = widget.querySelector("[data-discord-body]");

  // Not configured yet: keep the placeholder text from the HTML
  if (!/^\d{17,20}$/.test(userId)) return;

  setWidgetLink(widget, `https://discord.com/users/${userId}`);

  const statusLabels = {
    online: "Online",
    idle: "Idle",
    dnd: "Do not disturb",
    offline: "Offline",
  };

  const verbs = {
    0: "Playing",
    1: "Streaming",
    2: "Listening to",
    3: "Watching",
    5: "Competing in",
  };

  function render(presence) {
    if (!presence || !presence.discord_user) return;

    const user = presence.discord_user;
    const status = presence.discord_status || "offline";
    const name = user.global_name || user.display_name || user.username;
    const avatar = user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith("a_") ? "gif" : "png"}?size=128`
      : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`;

    let activity = "";
    if (presence.listening_to_spotify && presence.spotify) {
      activity = `Listening to ${presence.spotify.song} — ${presence.spotify.artist}`;
    } else if (Array.isArray(presence.activities)) {
      const custom = presence.activities.find((item) => item.type === 4);
      const game = presence.activities.find((item) => item.type !== 4);
      if (custom && custom.state) activity = custom.state;
      if (game) activity = `${verbs[game.type] || "Playing"} ${game.name}`;
    }

    const card = document.createElement("div");
    card.className = "dc";

    const avatarWrap = document.createElement("div");
    avatarWrap.className = "dc__avatar-wrap";

    const img = document.createElement("img");
    img.className = "dc__avatar";
    img.src = avatar;
    img.alt = "";
    img.loading = "lazy";

    const dot = document.createElement("span");
    dot.className = `dc__dot dc__dot--${status}`;
    avatarWrap.append(img, dot);

    const info = document.createElement("div");
    info.className = "dc__info";

    const nameEl = document.createElement("span");
    nameEl.className = "dc__name";
    nameEl.textContent = name;

    const tagEl = document.createElement("span");
    tagEl.className = "dc__tag";
    tagEl.textContent = `@${user.username}`;

    const statusEl = document.createElement("span");
    statusEl.className = "dc__status";
    statusEl.textContent = statusLabels[status] || status;

    info.append(nameEl, tagEl, statusEl);

    if (activity) {
      const activityEl = document.createElement("span");
      activityEl.className = "dc__activity";
      activityEl.textContent = activity;
      info.append(activityEl);
    }

    card.append(avatarWrap, info);
    body.replaceChildren(card);
  }

  const poll = () =>
    fetch(`https://api.lanyard.rest/v1/users/${userId}`)
      .then((res) => res.json())
      .then((json) => {
        if (json && json.success) render(json.data);
      })
      .catch(() => {});

  // First load over REST (works even if WebSocket is blocked)
  poll();

  // Live updates over WebSocket
  let ws = null;
  let heartbeat = null;
  let retry = null;
  let wsOpen = false;

  function connect() {
    if (!("WebSocket" in window)) return;
    try {
      ws = new WebSocket("wss://api.lanyard.rest/socket");
    } catch (error) {
      return;
    }

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (error) {
        return;
      }

      if (msg.op === 1) {
        // Hello: start heartbeat and subscribe to this user
        heartbeat = setInterval(() => {
          if (ws && ws.readyState === 1) ws.send(JSON.stringify({ op: 3, d: null }));
        }, msg.d.heartbeat_interval);
        ws.send(JSON.stringify({ op: 2, d: { subscribe_to_id: userId } }));
      } else if (msg.op === 0 && msg.t === "INIT_STATE") {
        wsOpen = true;
        const presence = msg.d && msg.d.discord_user ? msg.d : msg.d[userId];
        render(presence);
      } else if (msg.op === 0 && msg.t === "PRESENCE_UPDATE") {
        render(msg.d);
      }
    };

    ws.onclose = () => {
      clearInterval(heartbeat);
      wsOpen = false;
      clearTimeout(retry);
      retry = setTimeout(connect, 15000);
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch (error) {}
    };
  }

  connect();

  // Backup refresh while the socket is down
  setInterval(() => {
    if (!wsOpen && !document.hidden) poll();
  }, 60000);
}

/* ---------- Telegram (live card image from telegramcard.vercel.app) ---------- */
function initTelegramWidget(widget) {
  const username = (widget.dataset.username || "").trim().replace(/^@/, "");
  const body = widget.querySelector("[data-telegram-body]");

  // Not configured yet: keep the placeholder text from the HTML
  if (!/^[A-Za-z0-9_]{4,32}$/.test(username)) return;

  const profileUrl = `https://t.me/${username}`;
  setWidgetLink(widget, profileUrl);

  const card = document.createElement("a");
  card.className = "tg-card";
  card.href = profileUrl;
  card.target = "_blank";
  card.rel = "noopener";

  const img = document.createElement("img");
  img.className = "tg-card__img";
  img.alt = `Telegram profile @${username}`;
  img.loading = "lazy";

  // Colors match the site theme
  const src = new URL("https://telegramcard.vercel.app/");
  src.searchParams.set("username", username);
  src.searchParams.set("theme", "dark");
  src.searchParams.set("bgColor", "#2b1641");
  src.searchParams.set("textColor", "#fbeaf6");
  src.searchParams.set("subtleTextColor", "#b9a3c9");
  src.searchParams.set("extraColor", "#ff3fa4");
  img.src = src.toString();

  card.append(img);
  body.replaceChildren(card);
}

/* ---------- Steam (live miniprofile iframe from steam-miniprofile) ---------- */
function initSteamWidget(widget) {
  const steamId = (widget.dataset.steamId || "").trim();
  const body = widget.querySelector("[data-steam-body]");

  // Not configured yet: keep the placeholder text from the HTML
  if (!/^\d{1,17}$/.test(steamId)) return;

  const frame = document.createElement("iframe");
  frame.className = "steam-frame";
  frame.title = "Steam profile";
  frame.loading = "lazy";
  frame.scrolling = "no";
  frame.src = `https://gamer2810.github.io/steam-miniprofile/?accountId=${steamId}&lang=english`;

  body.replaceChildren(frame);
}

document.querySelectorAll('[data-widget="discord"]').forEach(initDiscordWidget);
document.querySelectorAll('[data-widget="telegram"]').forEach(initTelegramWidget);
document.querySelectorAll('[data-widget="steam"]').forEach(initSteamWidget);

// ===== Year in the footer =====
document.getElementById("year").textContent = new Date().getFullYear();

onScroll();
