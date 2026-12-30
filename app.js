(() => {
  "use strict";

  const API = "https://www.googleapis.com/calendar/v3";
  const SCOPE = [
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
    "https://www.googleapis.com/auth/calendar.events"
  ].join(" ");
  const $ = (id) => document.getElementById(id);
  const state = {
    accessToken: "",
    tokenExpiresAt: 0,
    tokenClient: null,
    calendars: [],
    events: [],
    calendarId: "",
    view: "list",
    date: new Date(),
    editing: null
  };
  state.date.setHours(0, 0, 0, 0);

  const config = window.CALENDAR_CONFIG || {};
  const clientId = config.googleClientId || "";
  const status = (text, isError = false) => {
    $("status").textContent = text;
    $("status").classList.toggle("error", isError);
  };
  const localDate = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const addDays = (date, amount) => {
    const next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
  };
  const startOfWeek = (date) => {
    const start = localDate(date);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start;
  };
  const toIso = (date) => date.toISOString();
  const dateLabel = (date, options) => new Intl.DateTimeFormat(undefined, options).format(date);
  const eventStart = (event) => event.start.dateTime ? new Date(event.start.dateTime) : new Date(`${event.start.date}T00:00:00`);
  const eventEnd = (event) => event.end.dateTime ? new Date(event.end.dateTime) : new Date(`${event.end.date}T00:00:00`);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const occursOn = (event, date) => eventStart(event) < addDays(localDate(date), 1) && eventEnd(event) > localDate(date);
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function loadGoogleLibraries() {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + 15000;
      const wait = () => {
        if (window.gapi && window.google?.accounts?.oauth2) {
          window.gapi.load("client", async () => {
            try {
              await window.gapi.client.init({
                discoveryDocs: ["https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest"]
              });
              resolve();
            } catch (error) {
              reject(error);
            }
          });
        } else if (Date.now() > deadline) {
          reject(new Error("Google sign-in could not be loaded. Check your connection and try again."));
        } else {
          window.setTimeout(wait, 100);
        }
      };
      wait();
    });
  }

  async function connect() {
    if (!clientId || !clientId.includes(".apps.googleusercontent.com")) {
      status("Set the Google OAuth web client ID in config.js before connecting.", true);
      return;
    }
    $("connect").disabled = true;
    status("Loading Google Calendar…");
    try {
      await loadGoogleLibraries();
      state.tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: async (response) => {
          $("connect").disabled = false;
          if (response.error) {
            status(`Google sign-in failed: ${response.error}`, true);
            return;
          }
          state.accessToken = response.access_token;
          state.tokenExpiresAt = Date.now() + Number(response.expires_in || 3600) * 1000;
          window.gapi.client.setToken({ access_token: state.accessToken });
          $("connect").hidden = true;
          $("disconnect").hidden = false;
          await loadCalendars();
        },
        error_callback: (error) => {
          $("connect").disabled = false;
          status(`Google sign-in failed: ${error.message || error.type}`, true);
        }
      });
      state.tokenClient.requestAccessToken({ prompt: "" });
    } catch (error) {
      $("connect").disabled = false;
      status(error.message || "Google Calendar could not be loaded.", true);
    }
  }

  function signOut() {
    if (state.accessToken && window.google?.accounts?.oauth2) {
      window.google.accounts.oauth2.revoke(state.accessToken);
    }
    state.accessToken = "";
    state.tokenExpiresAt = 0;
    state.calendars = [];
    state.events = [];
    state.calendarId = "";
    window.gapi?.client?.setToken(null);
    $("account-label").textContent = "Not connected";
    $("connect").hidden = false;
    $("disconnect").hidden = true;
    $("calendar-select").replaceChildren(new Option("Connect Google Calendar first"));
    $("calendar-select").disabled = true;
    $("new-event").disabled = true;
    render();
    status("Signed out. Your calendar data is no longer shown.");
  }

  async function refreshToken() {
    if (state.accessToken && Date.now() < state.tokenExpiresAt - 60000) return;
    if (!state.tokenClient) throw new Error("Reconnect to Google Calendar to continue.");
    await new Promise((resolve, reject) => {
      state.tokenClient.callback = (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error));
          return;
        }
        state.accessToken = response.access_token;
        state.tokenExpiresAt = Date.now() + Number(response.expires_in || 3600) * 1000;
        window.gapi.client.setToken({ access_token: state.accessToken });
        resolve();
      };
      state.tokenClient.requestAccessToken({ prompt: "" });
    });
  }

  async function api(path, options = {}) {
    await refreshToken();
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${state.accessToken}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers
      }
    });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(data?.error?.message || `Google Calendar returned ${response.status}.`);
    return data;
  }

  async function loadCalendars() {
    status("Loading your shared calendars…");
    try {
      const calendars = [];
      let pageToken = "";
      do {
        const query = new URLSearchParams({ maxResults: "250" });
        if (pageToken) query.set("pageToken", pageToken);
        const page = await api(`/users/me/calendarList?${query}`);
        calendars.push(...(page.items || []));
        pageToken = page.nextPageToken || "";
      } while (pageToken);
      state.calendars = calendars;
      const select = $("calendar-select");
      select.replaceChildren(...calendars.map((calendar) => {
        const option = new Option(`${calendar.summary}${calendar.primary ? " · primary" : ""}${calendar.accessRole === "reader" || calendar.accessRole === "freeBusyReader" ? " · view only" : ""}`, calendar.id);
        return option;
      }));
      if (!calendars.length) {
        status("No calendars are available for this Google account.", true);
        select.disabled = true;
        return;
      }
      state.calendarId = calendars.find((calendar) => calendar.primary)?.id || calendars[0].id;
      select.value = state.calendarId;
      select.disabled = false;
      $("account-label").textContent = "Connected to Google";
      await loadEvents();
    } catch (error) {
      status(error.message || "Could not load calendars.", true);
    }
  }

  function visibleRange() {
    if (state.view === "day") return [localDate(state.date), addDays(localDate(state.date), 1)];
    if (state.view === "week") {
      const start = startOfWeek(state.date);
      return [start, addDays(start, 7)];
    }
    if (state.view === "month") {
      const first = new Date(state.date.getFullYear(), state.date.getMonth(), 1);
      const start = startOfWeek(first);
      return [start, addDays(start, 42)];
    }
    return [localDate(state.date), addDays(localDate(state.date), 14)];
  }

  async function loadEvents() {
    if (!state.calendarId) return;
    $("new-event").disabled = !canWrite();
    const [start, end] = visibleRange();
    status("Loading events…");
    try {
      const events = [];
      let pageToken = "";
      do {
        const query = new URLSearchParams({
          timeMin: toIso(start),
          timeMax: toIso(end),
          singleEvents: "true",
          orderBy: "startTime",
          maxResults: "2500"
        });
        if (pageToken) query.set("pageToken", pageToken);
        const page = await api(`/calendars/${encodeURIComponent(state.calendarId)}/events?${query}`);
        events.push(...(page.items || []));
        pageToken = page.nextPageToken || "";
      } while (pageToken);
      state.events = events.filter((event) => event.status !== "cancelled").sort((a, b) => eventStart(a) - eventStart(b));
      render();
      const calendar = state.calendars.find((item) => item.id === state.calendarId);
      status(calendar?.accessRole === "reader" || calendar?.accessRole === "freeBusyReader"
        ? "View-only access. Ask the calendar owner to grant you permission to make changes."
        : `Updated ${dateLabel(new Date(), { hour: "numeric", minute: "2-digit" })}.`);
      $("new-event").disabled = !canWrite();
    } catch (error) {
      status(error.message || "Could not load events.", true);
      if (/invalid credentials|unauthorized|expired/i.test(error.message || "")) signOut();
    }
  }

  function canWrite() {
    const calendar = state.calendars.find((item) => item.id === state.calendarId);
    return ["owner", "writer"].includes(calendar?.accessRole);
  }

  function setTitle() {
    if (state.view === "day") {
      $("month-title").textContent = dateLabel(state.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    } else if (state.view === "week") {
      const start = startOfWeek(state.date);
      $("month-title").textContent = `${dateLabel(start, { month: "short", day: "numeric" })} – ${dateLabel(addDays(start, 6), { month: "short", day: "numeric", year: "numeric" })}`;
    } else if (state.view === "month") {
      $("month-title").textContent = dateLabel(state.date, { month: "long", year: "numeric" });
    } else {
      $("month-title").textContent = `The next two weeks`;
    }
  }

  function eventNode(event) {
    const row = make("article", "event-row");
    const start = eventStart(event);
    const allDay = Boolean(event.start.date);
    const time = make("div", "event-time", allDay ? "All day" : dateLabel(start, { hour: "numeric", minute: "2-digit" }));
    const card = make("div", "event-card");
    card.tabIndex = canWrite() ? 0 : -1;
    card.setAttribute("role", canWrite() ? "button" : "group");
    card.setAttribute("aria-label", `${event.summary || "(No title)"}${canWrite() ? ", edit event" : ""}`);
    card.append(make("h3", "", event.summary || "(No title)"));
    if (event.location) card.append(make("p", "", event.location));
    if (event.description) card.append(make("p", "", event.description));
    if (canWrite()) {
      card.addEventListener("click", () => openEvent(event));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openEvent(event);
        }
      });
    }
    row.append(time, card);
    return row;
  }

  function dayGroup(container, date, events) {
    const heading = make("div", "day-heading");
    heading.append(
      make("h2", "", dateLabel(date, { weekday: "long" })),
      make("span", "", dateLabel(date, { month: "long", day: "numeric" }))
    );
    container.append(heading);
    if (!events.length) container.append(make("p", "empty", "Nothing on the calendar."));
    events.forEach((event) => container.append(eventNode(event)));
  }

  function renderList() {
    const container = $("events");
    if (state.view === "day") {
      const events = state.events.filter((event) => occursOn(event, state.date));
      dayGroup(container, state.date, events);
      return;
    }
    if (state.view === "week") {
      const start = startOfWeek(state.date);
      for (let index = 0; index < 7; index++) {
        const date = addDays(start, index);
        dayGroup(container, date, state.events.filter((event) => occursOn(event, date)));
      }
      return;
    }
    if (!state.events.length) {
      container.append(make("p", "empty", "No events in this date range."));
      return;
    }
    let previousDay = "";
    state.events.forEach((event) => {
      const date = eventStart(event);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      if (key !== previousDay) {
        const heading = make("div", "day-heading");
        heading.append(
          make("h2", "", dateLabel(date, { weekday: "long" })),
          make("span", "", dateLabel(date, { month: "long", day: "numeric" }))
        );
        container.append(heading);
        previousDay = key;
      }
      container.append(eventNode(event));
    });
  }

  function renderMonth() {
    const container = $("events");
    const grid = make("div", "month-grid");
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((name) => grid.append(make("div", "weekday", name)));
    const first = new Date(state.date.getFullYear(), state.date.getMonth(), 1);
    const start = startOfWeek(first);
    for (let index = 0; index < 42; index++) {
      const date = addDays(start, index);
      const cell = make("div", `month-cell${date.getMonth() === state.date.getMonth() ? "" : " outside"}${sameDay(date, new Date()) ? " today" : ""}`);
      const number = make("span", `month-date${sameDay(date, new Date()) ? " today-number" : ""}`, String(date.getDate()));
      cell.append(number);
      const events = state.events.filter((event) => occursOn(event, date));
      events.slice(0, 3).forEach((event) => {
        const label = make("div", "month-event", `${event.start.dateTime ? dateLabel(eventStart(event), { hour: "numeric", minute: "2-digit" }) + " " : ""}${event.summary || "(No title)"}`);
        label.dataset.eventId = event.id;
        cell.append(label);
      });
      if (events.length > 3) cell.append(make("div", "month-event", `+${events.length - 3} more`));
      cell.addEventListener("click", (e) => {
        const eventId = e.target.closest(".month-event")?.dataset.eventId;
        if (eventId) {
          const selected = events.find((event) => event.id === eventId);
          if (selected && canWrite()) openEvent(selected);
          return;
        }
        if (canWrite()) openEvent(null, date);
      });
      grid.append(cell);
    }
    container.append(grid);
  }

  function render() {
    setTitle();
    $("events").replaceChildren();
    document.querySelectorAll("[data-view]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.view === state.view);
      button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
    });
    if (!state.accessToken) return;
    if (state.view === "month") renderMonth();
    else renderList();
  }

  function inputDateTime(date) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function openEvent(event, date = state.date) {
    if (!canWrite()) return;
    state.editing = event;
    $("dialog-title").textContent = event ? "Edit event" : "New event";
    $("event-title").value = event?.summary || "";
    $("event-start").value = inputDateTime(event ? eventStart(event) : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9));
    $("event-end").value = inputDateTime(event ? eventEnd(event) : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 10));
    $("event-location").value = event?.location || "";
    $("event-description").value = event?.description || "";
    $("delete-event").hidden = !event;
    $("form-error").textContent = "";
    $("event-dialog").showModal();
    $("event-title").focus();
  }

  async function saveEvent(event) {
    event.preventDefault();
    const start = new Date($("event-start").value);
    const end = new Date($("event-end").value);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      $("form-error").textContent = "Choose an end time later than the start.";
      return;
    }
    const payload = {
      summary: $("event-title").value.trim(),
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      location: $("event-location").value.trim(),
      description: $("event-description").value
    };
    const button = $("event-form").querySelector('[type="submit"]');
    button.disabled = true;
    $("form-error").textContent = "";
    try {
      const path = `/calendars/${encodeURIComponent(state.calendarId)}/events`;
      if (state.editing) {
        await api(`${path}/${encodeURIComponent(state.editing.id)}`, { method: "PUT", body: JSON.stringify(payload) });
      } else {
        await api(path, { method: "POST", body: JSON.stringify(payload) });
      }
      $("event-dialog").close();
      await loadEvents();
    } catch (error) {
      $("form-error").textContent = error.message || "The event could not be saved.";
    } finally {
      button.disabled = false;
    }
  }

  async function deleteEvent() {
    if (!state.editing || !window.confirm(`Delete "${state.editing.summary || "(No title)"}"?`)) return;
    $("delete-event").disabled = true;
    try {
      await api(`/calendars/${encodeURIComponent(state.calendarId)}/events/${encodeURIComponent(state.editing.id)}`, { method: "DELETE" });
      $("event-dialog").close();
      await loadEvents();
    } catch (error) {
      $("form-error").textContent = error.message || "The event could not be deleted.";
    } finally {
      $("delete-event").disabled = false;
    }
  }

  $("connect").addEventListener("click", connect);
  $("disconnect").addEventListener("click", signOut);
  $("calendar-select").addEventListener("change", (event) => {
    state.calendarId = event.target.value;
    $("new-event").disabled = !canWrite();
    loadEvents();
  });
  $("new-event").addEventListener("click", () => openEvent(null, state.date));
  $("event-form").addEventListener("submit", saveEvent);
  $("delete-event").addEventListener("click", deleteEvent);
  $("close-dialog").addEventListener("click", () => $("event-dialog").close());
  document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => {
    state.view = button.dataset.view;
    render();
    if (state.accessToken) loadEvents();
  }));
  $("previous").addEventListener("click", () => moveDate(-1));
  $("next").addEventListener("click", () => moveDate(1));
  $("today").addEventListener("click", () => {
    state.date = localDate(new Date());
    render();
    if (state.accessToken) loadEvents();
  });
  function moveDate(direction) {
    const next = new Date(state.date);
    if (state.view === "month") next.setMonth(next.getMonth() + direction);
    else if (state.view === "week") next.setDate(next.getDate() + direction * 7);
    else if (state.view === "list") next.setDate(next.getDate() + direction * 14);
    else next.setDate(next.getDate() + direction);
    state.date = next;
    render();
    if (state.accessToken) loadEvents();
  }
  $("event-dialog").addEventListener("click", (event) => {
    if (event.target === $("event-dialog")) $("event-dialog").close();
  });

  if (!clientId) status("Add your Google OAuth web client ID to config.js, then deploy to enable calendar sign-in.");
  render();
})();
