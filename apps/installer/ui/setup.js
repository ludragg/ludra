const messages = {
  pt: {
    minimize: "Minimizar",
    close: "Fechar",
    start: {
      title: "Ludra",
      body: "Voz, chat e compartilhamento de tela com seus amigos. Vamos baixar a versão mais recente e instalar para você.",
      action: "Instalar Ludra",
    },
    downloading: {
      title: "Baixando o Ludra",
      body: "Pegando a versão mais recente e conferindo a assinatura.",
    },
    installing: { title: "Instalando", body: "Só mais um instante." },
    updating: {
      title: "Instalando a atualização",
      body: "O Ludra vai abrir sozinho em instantes.",
    },
    done: {
      title: "Tudo pronto",
      body: "O Ludra está instalado. O atalho está na sua área de trabalho.",
      action: "Abrir Ludra",
    },
    uninstall: {
      start: {
        title: "Desinstalar o Ludra",
        body: "O Ludra será removido deste PC. Suas conversas e amigos continuam na sua conta.",
        action: "Desinstalar",
      },
      cancel: "Cancelar",
      wipe: ["Remover tudo", "Apaga também configurações e arquivos baixados."],
      removing: { title: "Removendo o Ludra", body: "Só mais um instante." },
      stages: {
        closing: "Fechando o Ludra",
        removing: "Removendo o app",
        wiping: "Apagando configurações e arquivos baixados",
      },
      done: {
        title: "Ludra removido",
        body: "O Ludra foi removido. Suas configurações e arquivos baixados continuam aqui, se você voltar.",
        action: "Fechar",
      },
      wiped: "O Ludra e tudo o que ele guardou neste PC foram apagados.",
      errors: {
        missing: [
          "O Ludra não está instalado",
          "Não encontramos a instalação do Ludra neste PC.",
        ],
        uninstall: [
          "Não foi possível remover o Ludra",
          "Feche o Ludra se ele estiver aberto e tente de novo.",
        ],
      },
    },
    progress: "{percent}% ({received} de {total})",
    retry: "Tentar novamente",
    errors: {
      offline: [
        "Sem conexão com a internet",
        "Não foi possível falar com os servidores do Ludra. Nada foi instalado. Confira sua conexão e tente de novo.",
      ],
      server: [
        "Os servidores do Ludra não responderam",
        "Nada foi instalado. Tente de novo em alguns minutos.",
      ],
      interrupted: [
        "O download foi interrompido",
        "A conexão caiu no meio do download. Tente de novo.",
      ],
      disk: [
        "Não foi possível salvar o instalador",
        "Libere espaço no disco ou confira seu antivírus e tente de novo.",
      ],
      verify: [
        "O download não pôde ser verificado",
        "O arquivo não bate com a assinatura do Ludra, então nada foi instalado. Tente de novo em alguns minutos.",
      ],
      install: [
        "Não foi possível instalar o Ludra",
        "Feche o Ludra se ele estiver aberto, confira seu antivírus e tente de novo.",
      ],
      update: [
        "Não foi possível atualizar o Ludra",
        "Confira seu antivírus e tente de novo. A versão mais recente será baixada outra vez.",
      ],
      launch: [
        "O Ludra não abriu",
        "Abra pelo atalho na área de trabalho ou no menu Iniciar.",
      ],
    },
  },
  en: {
    minimize: "Minimize",
    close: "Close",
    start: {
      title: "Ludra",
      body: "Voice, chat and screen sharing with your friends. We'll download the latest version and install it for you.",
      action: "Install Ludra",
    },
    downloading: {
      title: "Downloading Ludra",
      body: "Getting the latest version and checking its signature.",
    },
    installing: { title: "Installing", body: "Just a moment." },
    updating: {
      title: "Installing the update",
      body: "Ludra will open by itself in a moment.",
    },
    done: {
      title: "All set",
      body: "Ludra is installed. You'll find the shortcut on your desktop.",
      action: "Open Ludra",
    },
    uninstall: {
      start: {
        title: "Uninstall Ludra",
        body: "Ludra will be removed from this PC. Your conversations and friends stay in your account.",
        action: "Uninstall",
      },
      cancel: "Cancel",
      wipe: [
        "Remove everything",
        "Also deletes settings and downloaded files.",
      ],
      removing: { title: "Removing Ludra", body: "Just a moment." },
      stages: {
        closing: "Closing Ludra",
        removing: "Removing the app",
        wiping: "Deleting settings and downloaded files",
      },
      done: {
        title: "Ludra removed",
        body: "Ludra was removed. Your settings and downloaded files are still here if you come back.",
        action: "Close",
      },
      wiped: "Ludra and everything it kept on this PC were deleted.",
      errors: {
        missing: [
          "Ludra is not installed",
          "We couldn't find Ludra installed on this PC.",
        ],
        uninstall: [
          "Couldn't remove Ludra",
          "Close Ludra if it's open and try again.",
        ],
      },
    },
    progress: "{percent}% ({received} of {total})",
    retry: "Try again",
    errors: {
      offline: [
        "No internet connection",
        "Couldn't reach Ludra's servers. Nothing was installed. Check your connection and try again.",
      ],
      server: [
        "Ludra's servers didn't answer",
        "Nothing was installed. Try again in a few minutes.",
      ],
      interrupted: [
        "The download was interrupted",
        "The connection dropped during the download. Try again.",
      ],
      disk: [
        "Couldn't save the installer",
        "Free up disk space or check your antivirus and try again.",
      ],
      verify: [
        "The download couldn't be verified",
        "The file doesn't match Ludra's signature, so nothing was installed. Try again in a few minutes.",
      ],
      install: [
        "Couldn't install Ludra",
        "Close Ludra if it's open, check your antivirus and try again.",
      ],
      update: [
        "Couldn't update Ludra",
        "Check your antivirus and try again. The latest version will be downloaded again.",
      ],
      launch: [
        "Ludra didn't open",
        "Open it from the shortcut on your desktop or in the Start menu.",
      ],
    },
  },
};

let language = navigator.language.toLowerCase().startsWith("pt") ? "pt" : "en";
let text = messages[language];
const tauri = window.__TAURI__;
const root = document.querySelector(".setup");
const title = document.querySelector(".setup__title");
const body = document.querySelector(".setup__body");
const detail = document.querySelector(".setup__detail");
const action = document.querySelector(".setup__action");
const progress = document.querySelector(".setup__progress");
const dragon = document.querySelector(".setup__dragon");
const option = document.querySelector(".setup__option");
const check = document.querySelector(".setup__check");
const cancel = document.querySelector('[data-action="cancel"]');
const stagePercent = { closing: 15, removing: 55, wiping: 85 };

let state = "start";
let mode = "install";
let local = false;
let alert = false;
let attempted = false;

function spikes(cx, cy, radius, inner, turn) {
  const corners = [];
  for (let index = 0; index < 24; index++) {
    const reach = index % 2 === 0 ? radius : radius * inner;
    const angle = ((turn + index * 15) * Math.PI) / 180 - Math.PI / 2;
    corners.push(
      `${(cx + reach * Math.cos(angle)).toFixed(1)} ${(cy + reach * Math.sin(angle)).toFixed(1)}`,
    );
  }
  return `M${corners.join(" L")} Z`;
}

function drawRings() {
  const group = document.querySelector(".setup__rings");
  [100, 160, 230, 310, 400].forEach((radius, index) => {
    const ring = document.createElementNS("http://www.w3.org/2000/svg", "path");
    ring.setAttribute("d", spikes(430, 160, radius, 0.86, index % 2 ? 15 : 0));
    ring.classList.add("setup__ring");
    if (index % 3 === 1) {
      ring.classList.add("setup__ring--accent");
    }
    ring.style.setProperty("--ring-opacity", String(0.36 - index * 0.05));
    ring.style.animationDelay = `${-index * 1.6}s`;
    group.append(ring);
  });
  const frame = spikes(82, 82, 78, 0.9, 0);
  document.querySelector(".setup__plate").setAttribute("d", frame);
  progress.setAttribute("d", frame);
}

function size(bytes) {
  const megabytes = bytes / (1024 * 1024);
  return `${new Intl.NumberFormat(language === "pt" ? "pt-BR" : "en", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(megabytes)}MB`;
}

function format(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
}

function show(next, copy, extra = "") {
  state = next;
  root.dataset.state = next;
  dragon.src =
    mode === "uninstall" || alert || next === "error"
      ? "dragon-alert.png"
      : "dragon.png";
  option.hidden = !(mode === "uninstall" && next === "start");
  cancel.hidden = option.hidden && !(mode === "update" && next === "error");
  title.textContent = copy.title;
  body.textContent = copy.body;
  detail.textContent = extra;
  action.textContent = copy.action ?? "";
}

function setProgress(percent) {
  progress.style.strokeDasharray = `${Math.max(percent, 0.5)} 100`;
}

async function update() {
  if (state === "downloading" || state === "installing") {
    return;
  }
  attempted = true;
  setProgress(100);
  show("installing", text.updating);
  try {
    await tauri.core.invoke("update");
    await open();
  } catch (failure) {
    fail(failure);
  }
}

async function install() {
  const useLocal = local && !attempted;
  attempted = true;
  setProgress(useLocal ? 100 : 0);
  show(
    useLocal ? "installing" : "downloading",
    useLocal ? text.installing : text.downloading,
  );
  const channel = new tauri.core.Channel();
  channel.onmessage = (message) => {
    if (message.step === "downloading") {
      const percent = message.total
        ? Math.min(100, Math.floor((message.received / message.total) * 100))
        : 0;
      setProgress(percent);
      detail.textContent = message.total
        ? format(text.progress, {
            percent,
            received: size(message.received),
            total: size(message.total),
          })
        : "";
    } else if (message.step === "installing") {
      setProgress(100);
      show("installing", mode === "update" ? text.updating : text.installing);
    }
  };
  try {
    await tauri.core.invoke("install", { local: useLocal, progress: channel });
    if (mode === "update") {
      await open();
      return;
    }
    show("done", text.done);
    action.focus();
  } catch (failure) {
    fail(failure);
  }
}

function fail(failure) {
  const [heading, description] = text.errors[failure] ?? text.errors.install;
  show("error", { title: heading, body: description, action: text.retry });
  action.focus();
}

async function uninstall() {
  const copy = text.uninstall;
  const wipe = check.checked;
  show("removing", copy.removing);
  setProgress(0);
  const channel = new tauri.core.Channel();
  channel.onmessage = (message) => {
    const percent = stagePercent[message.step];
    if (percent !== undefined) {
      setProgress(percent);
      detail.textContent = copy.stages[message.step];
    }
  };
  try {
    await tauri.core.invoke("uninstall", { wipe, progress: channel });
    setProgress(100);
    show("done", { ...copy.done, body: wipe ? copy.wiped : copy.done.body });
    action.focus();
  } catch (failure) {
    const [heading, description] =
      copy.errors[failure] ?? copy.errors.uninstall;
    show("error", {
      title: heading,
      body: description,
      action: failure === "missing" ? copy.done.action : text.retry,
    });
    action.focus();
  }
}

function closeWindow() {
  tauri.window.getCurrentWindow().close();
}

async function open() {
  try {
    await tauri.core.invoke("open_ludra");
  } catch (failure) {
    const [heading, description] = text.errors[failure] ?? text.errors.launch;
    show("done", {
      title: heading,
      body: description,
      action: text.done.action,
    });
  }
}

action.addEventListener("click", () => {
  if (mode === "uninstall") {
    if (state === "done" || action.textContent === text.uninstall.done.action) {
      closeWindow();
    } else if (state === "start" || state === "error") {
      uninstall();
    }
  } else if (state === "start" || state === "error") {
    install();
  } else if (state === "done") {
    open();
  }
});

document
  .querySelector('[data-action="minimize"]')
  .addEventListener("click", () => {
    tauri.window.getCurrentWindow().minimize();
  });

document
  .querySelector('[data-action="close"]')
  .addEventListener("click", closeWindow);

cancel.addEventListener("click", () =>
  mode === "update" ? open() : closeWindow(),
);

document.addEventListener("contextmenu", (event) => event.preventDefault());

document.addEventListener("mousedown", (event) => {
  if (
    event.button === 0 &&
    event.clientY < 32 &&
    !event.target.closest("button, a, label")
  ) {
    tauri.window.getCurrentWindow().startDragging();
  }
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (
    key === "f5" ||
    ((event.ctrlKey || event.metaKey) &&
      ["r", "p", "f", "g", "u", "j", "s"].includes(key))
  ) {
    event.preventDefault();
  }
});

function translate() {
  text = messages[language];
  document.documentElement.lang = language === "pt" ? "pt-BR" : "en";
  document
    .querySelector('[data-action="minimize"]')
    .setAttribute("aria-label", text.minimize);
  document
    .querySelector('[data-action="close"]')
    .setAttribute("aria-label", text.close);
  cancel.textContent =
    mode === "update" ? text.done.action : text.uninstall.cancel;
  document.querySelector(".setup__option-title").textContent =
    text.uninstall.wipe[0];
  document.querySelector(".setup__option-body").textContent =
    text.uninstall.wipe[1];
}

function enter(request) {
  mode = request.mode;
  local = request.local;
  alert = request.alert;
  if (request.language in messages) {
    language = request.language;
  }
  translate();
  root.dataset.mode = mode;
  root.dataset.alert = String(alert);
  if (mode === "update") {
    update();
  } else if (mode === "uninstall") {
    show("start", text.uninstall.start);
  } else {
    show("start", text.start);
  }
  root.hidden = false;
  action.focus();
}

drawRings();

tauri.event.listen("update", () => {
  if (mode === "install") {
    enter({ mode: "update", local: true, language, alert });
  }
});

tauri.core
  .invoke("request")
  .catch(() => ({
    mode: "install",
    local: false,
    language: null,
    alert: false,
  }))
  .then(enter);
