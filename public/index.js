"use strict";

const authLink = document.getElementById("auth-link");
const authModal = document.getElementById("auth-modal");
const modalClose = document.getElementById("modal-close");
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const switchToRegister = document.getElementById("switch-to-register");
const switchToLogin = document.getElementById("switch-to-login");
const loginBtnModal = document.getElementById("modal-login-btn");
const registerBtnModal = document.getElementById("modal-register-btn");
const loginErrorModal = document.getElementById("modal-login-error");
const registerErrorModal = document.getElementById("modal-register-error");
const registerCodeInput = document.getElementById("modal-reg-code");
let registration = { codeRequired: false, closed: false };
const loadingOverlay = document.getElementById("loading-overlay");

async function waitForServerReady() {
  const maxAttempts = 120;
  let attempts = 0;
  const statusEl = document.getElementById("loading-status");

  while (attempts < maxAttempts) {
    try {
      const res = await fetch("/health", { credentials: "include" });

      if (res.status === 200) {
        const data = await res.json();
        if (data.database === "connected") {
          console.log("✓ Server and database are ready!");
          statusEl.textContent = "Loading...";
          hideSpinner();
          return;
        } else {
          statusEl.textContent = "Connecting to database...";
        }
      } else if (res.status === 503) {
        statusEl.textContent = "Database connection pending...";
      } else if (res.status === 401) {
        console.log("✓ Server is responding!");
        hideSpinner();
        return;
      }
    } catch (err) {
      statusEl.textContent = `Waiting for server... (${attempts + 1}/${maxAttempts})`;
      console.log(`Server not ready yet (${attempts + 1}/${maxAttempts})…`);
    }

    attempts++;
    await new Promise((r) => setTimeout(r, 1000));
  }

  console.error("⚠ Server startup timeout after 120 seconds");
  statusEl.textContent = "Server not responding. Please refresh the page.";
  setTimeout(() => hideSpinner(), 5000);
}

async function apiFetch(url, options = {}) {
  showSpinner();

  try {
    const res = await fetch(url, {
      credentials: "include",
      ...options,
    });

    hideSpinner();
    return res;
  } catch (err) {
    hideSpinner();
    throw err;
  }
}

async function showStorageFull(response) {
  const data = await response.json().catch(() => ({}));
  alert(data.error || "Your storage is full. Delete tasks to free space.");
}

waitForServerReady().then(() => {
  checkAuthAndUpdateNav();
  loadTasks();
});

function openAuthModal(mode = "login") {
  if (mode === "login") {
    loginForm.style.display = "block";
    registerForm.style.display = "none";
    document.getElementById("modal-title").innerText = "Sign In";
  } else {
    loginForm.style.display = "none";
    registerForm.style.display = "block";
    document.getElementById("modal-title").innerText = "Register";
    loadRegistration();
  }
  authModal.style.display = "flex";
}

async function loadRegistration() {
  try {
    const res = await fetch("/api/auth/registration");
    if (!res.ok) return;
    registration = await res.json();
  } catch {
    return;
  }

  const show = (element, isShown) => {
    element.style.display = isShown ? "" : "none";
  };
  show(document.getElementById("register-closed"), registration.closed);
  show(document.getElementById("register-fields"), !registration.closed);
  show(
    document.getElementById("register-code-group"),
    registration.codeRequired,
  );
  show(registerBtnModal, !registration.closed);
  if (registration.closed) registerErrorModal.textContent = "";
}

function closeAuthModal() {
  authModal.style.display = "none";
}

modalClose.onclick = closeAuthModal;
switchToRegister.onclick = () => openAuthModal("register");
switchToLogin.onclick = () => openAuthModal("login");
authLink.onclick = (e) => {
  e.preventDefault();
  openAuthModal("login");
};

async function checkAuthAndUpdateNav() {
  try {
    const res = await apiFetch("/api/auth/me");
    if (!res.ok) throw new Error("Not authed");
    const me = await res.json();

    authLink.textContent = `Sign Out (${me.username})`;
    authLink.onclick = async (e) => {
      e.preventDefault();
      try {
        const res = await apiFetch("/api/auth/logout", { method: "POST" });
        if (!res.ok) throw new Error("Failed to sign out");
      } catch {
        alert("Could not sign out. Please try again.");
        return;
      }
      authLink.textContent = "Sign In";
      authLink.onclick = (ev) => {
        ev.preventDefault();
        openAuthModal("login");
      };
      loadTasks();
    };
  } catch {
    authLink.textContent = "Sign In";
    authLink.onclick = (e) => {
      e.preventDefault();
      openAuthModal("login");
    };
  }
}

const taskList = document.getElementById("tasks");
const sortByIdCheckbox = document.getElementById("sortById");
const sortByPriorityCheckbox = document.getElementById("sortByPriority");
const sortByCategoryCheckbox = document.getElementById("sortByCategory");

let editingTask = null;
let renderedTasks = [];

function formatDeadline(deadline) {
  if (!deadline || deadline === "No Deadline") return "No Deadline";
  const d = new Date(deadline);
  if (isNaN(d.getTime())) return "No Deadline";

  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} | ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

function toDatetimeLocalValue(deadline) {
  if (!deadline) return "";
  const d = new Date(deadline);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

function toIsoDeadline(localValue) {
  return localValue ? new Date(localValue).toISOString() : null;
}

function clearTasks() {
  editingTask = null;
  renderedTasks = [];
  taskList.innerHTML = "";
  document.getElementById("total-tasks").innerText = 0;
  document.getElementById("completed-tasks").innerText = 0;
}

function computeDeadlineFlags(task) {
  let oneDayLeft = false;
  let oneHourLeft = false;
  let timeIsUp = false;

  if (!task.done && task.deadline && task.deadline !== "No Deadline") {
    const deadlineDate = new Date(task.deadline);
    const now = new Date();
    const diffTime = deadlineDate.getTime() - now.getTime();
    const diffDays = diffTime / (1000 * 60 * 60 * 24);
    const diffHours = diffTime / (1000 * 60 * 60);

    if (diffDays <= 1 && diffDays > 0) oneDayLeft = true;
    if (diffHours <= 1 && diffHours > 0) oneHourLeft = true;
    if (now.getTime() > deadlineDate.getTime()) timeIsUp = true;
  }

  return { oneDayLeft, oneHourLeft, timeIsUp };
}

function updateDeadlineState(listItem, task) {
  const { oneDayLeft, oneHourLeft, timeIsUp } = computeDeadlineFlags(task);
  listItem.classList.toggle("one-day-left", oneDayLeft);
  listItem.classList.toggle("one-hour-left", oneHourLeft);
  listItem.classList.toggle("time-is-up", timeIsUp);

  const textDiv = listItem.querySelector("div.task-text");
  if (timeIsUp && textDiv && !textDiv.querySelector(".expired-label")) {
    const expiredSpan = document.createElement("span");
    expiredSpan.className = "expired-label";
    expiredSpan.style.color = "#750000";
    expiredSpan.textContent = " Expired!";
    textDiv.appendChild(expiredSpan);
  }
}

setInterval(() => {
  renderedTasks.forEach(({ listItem, task }) =>
    updateDeadlineState(listItem, task),
  );
}, 30000);

async function loadTasks() {
  try {
    const response = await apiFetch("/api/tasks");
    if (response.status === 401) {
      clearTasks();
      openAuthModal("login");
      return;
    }
    if (!response.ok) throw new Error("Failed to load tasks");

    let tasks = await response.json();

    document.getElementById("total-tasks").innerText = tasks.length;
    document.getElementById("completed-tasks").innerText = tasks.filter(
      (t) => t.done,
    ).length;

    tasks = tasks.sort((a, b) => {
      if (a.done !== b.done) return a.done - b.done;

      if (sortByIdCheckbox.checked) {
        return a.id - b.id;
      } else if (sortByPriorityCheckbox.checked) {
        const priorityOrder = { High: 1, Medium: 2, Low: 3 };
        return priorityOrder[a.priority] - priorityOrder[b.priority];
      } else if (sortByCategoryCheckbox.checked) {
        const categoryOrder = {
          Private: 1,
          Work: 2,
          School: 3,
          "No Category": 4,
        };
        return categoryOrder[a.category] - categoryOrder[b.category];
      } else {
        const dateA =
          a.deadline && a.deadline !== "No Deadline"
            ? new Date(a.deadline).getTime()
            : Number.MAX_SAFE_INTEGER;
        const dateB =
          b.deadline && b.deadline !== "No Deadline"
            ? new Date(b.deadline).getTime()
            : Number.MAX_SAFE_INTEGER;
        return dateA - dateB;
      }
    });

    taskList.innerHTML = "";
    renderedTasks = [];

    for (const task of tasks) {
      if (editingTask?.dataset.taskId === String(task.id)) {
        taskList.appendChild(editingTask);
        renderedTasks.push({ listItem: editingTask, task });
        continue;
      }

      const listItem = document.createElement("li");
      listItem.dataset.taskId = task.id;

      const doneCheckbox = document.createElement("input");
      doneCheckbox.type = "checkbox";
      doneCheckbox.className = "done-checkbox";
      doneCheckbox.style.accentColor = "#d4a574";
      doneCheckbox.checked = !!task.done;

      const idDiv = document.createElement("div");
      idDiv.className = "task-id";
      idDiv.textContent = task.userTaskNumber ?? task.id;

      const textDiv = document.createElement("div");
      textDiv.className = "task-text";
      textDiv.textContent = task.taskText;

      const deadlineDiv = document.createElement("div");
      deadlineDiv.className = "task-deadline";
      deadlineDiv.textContent = formatDeadline(task.deadline);

      const categoryDiv = document.createElement("div");
      categoryDiv.className = "task-category";
      categoryDiv.textContent = task.category;

      const priorityDiv = document.createElement("div");
      priorityDiv.className = "task-priority";
      priorityDiv.textContent = task.priority;

      const editBtn = document.createElement("button");
      editBtn.className = "editBtn";
      editBtn.textContent = "Edit";

      const deleteBtn = document.createElement("button");
      deleteBtn.className = "deleteBtn";
      deleteBtn.textContent = "X";

      listItem.appendChild(doneCheckbox);
      listItem.appendChild(idDiv);
      listItem.appendChild(textDiv);
      listItem.appendChild(deadlineDiv);
      listItem.appendChild(categoryDiv);
      listItem.appendChild(priorityDiv);
      listItem.appendChild(editBtn);
      listItem.appendChild(deleteBtn);

      doneCheckbox.onchange = async (e) => {
        try {
          const isDone = e.target.checked;
          const response = await apiFetch(`/api/tasks/${task.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ done: isDone }),
          });
          if (!response.ok) throw new Error("Failed to update task");

          if (isDone) {
            listItem.classList.add("done-task");
            setTimeout(() => {
              loadTasks();
              showNotification("✅ Task Completed!");
            }, 500);
          } else {
            listItem.classList.add("undone-task");
            setTimeout(() => {
              loadTasks();
              showNotification("❌ Task Unchecked!");
            }, 500);
          }
        } catch {
          alert("Could not update task. Please try again.");
          e.target.checked = !e.target.checked;
        }
      };

      deleteBtn.onclick = () => {
        const deleteModal = document.getElementById("delete-modal");
        deleteModal.style.display = "flex";
        const confirmBtn = document.getElementById("delete-confirm-btn");
        const cancelBtn = document.getElementById("delete-cancel-btn");

        confirmBtn.onclick = null;
        cancelBtn.onclick = null;

        confirmBtn.onclick = async () => {
          try {
            const response = await apiFetch(`/api/tasks/${task.id}`, {
              method: "DELETE",
            });
            if (!response.ok) throw new Error("Failed to delete task");
            deleteModal.style.display = "none";
            listItem.classList.add("remove-task");
            setTimeout(() => {
              listItem.remove();
              loadTasks();
              showNotification("❌ Task Deleted!");
            }, 500);
          } catch {
            alert("Could not delete task. Please try again.");
            deleteModal.style.display = "none";
          }
        };

        cancelBtn.onclick = () => {
          deleteModal.style.display = "none";
        };

        confirmBtn.focus();
      };

      editBtn.onclick = () => {
        if (editingTask && editingTask !== listItem) {
          showEditModal(
            () => {
              const saveBtn = editingTask.querySelector(".saveBtn");
              if (saveBtn) saveBtn.click();
            },
            () => {
              editingTask = null;
              loadTasks();
            },
            () => {
              if (editingTask) {
                const input = editingTask.querySelector("#edit-text");
                if (input) input.focus();
              }
            },
          );
          return;
        }

        editingTask = listItem;
        const deadlineValue = toDatetimeLocalValue(task.deadline);

        listItem.innerHTML = `
          <div class="task-id">${task.userTaskNumber ?? task.id}</div>
          <input id="edit-text" type="text" maxlength="100" style="outline:none;" class="task-text" />
          <input id="edit-deadline" type="datetime-local" value="${deadlineValue}" class="task-deadline" />
          <select id="edit-category" class="task-category">
            <option value="Private" ${
              task.category === "Private" ? "selected" : ""
            }>Private</option>
            <option value="Work" ${
              task.category === "Work" ? "selected" : ""
            }>Work</option>
            <option value="School" ${
              task.category === "School" ? "selected" : ""
            }>School</option>
            <option value="No Category" ${
              task.category === "No Category" ? "selected" : ""
            }>No Category</option>
          </select>
          <select id="edit-priority" class="task-priority">
            <option value="Low" ${
              task.priority === "Low" ? "selected" : ""
            }>Low</option>
            <option value="Medium" ${
              task.priority === "Medium" ? "selected" : ""
            }>Medium</option>
            <option value="High" ${
              task.priority === "High" ? "selected" : ""
            }>High</option>
          </select>
          <button class="saveBtn">Save</button>
          <button class="cancelBtn">Cancel</button>
        `;

        const saveBtn = listItem.querySelector(".saveBtn");
        const cancelBtn = listItem.querySelector(".cancelBtn");
        const editText = listItem.querySelector("#edit-text");
        editText.value = task.taskText;
        const editDeadline = listItem.querySelector("#edit-deadline");
        const editCategory = listItem.querySelector("#edit-category");
        const editPriority = listItem.querySelector("#edit-priority");

        [editText, editDeadline, editCategory, editPriority].forEach((el) => {
          el.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              saveBtn.click();
            }
          });
        });

        saveBtn.onclick = async () => {
          const newText = editText.value.trim();
          const newDeadline = editDeadline.value;
          const newCategory = editCategory.value;
          const newPriority = editPriority.value;

          if (!newText) return;

          try {
            const response = await apiFetch(`/api/tasks/${task.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                taskText: newText,
                deadline: toIsoDeadline(newDeadline),
                category: newCategory,
                priority: newPriority,
              }),
            });
            if (response.status === 413) return showStorageFull(response);
            if (!response.ok) throw new Error("Failed to update task");
            showNotification("✏️ Task Updated!");
            editingTask = null;
            loadTasks();
          } catch {
            alert("Could not update task. Please try again.");
          }
        };

        cancelBtn.onclick = () => {
          editingTask = null;
          loadTasks();
        };
      };

      updateDeadlineState(listItem, task);
      taskList.appendChild(listItem);
      renderedTasks.push({ listItem, task });
    }

    if (!editingTask?.isConnected) editingTask = null;
  } catch {
    alert("Could not load tasks. Please try again.");
  }
}

async function doLoginModal() {
  loginErrorModal.textContent = "";

  try {
    const username = document
      .getElementById("modal-login-username")
      .value.trim();
    const password = document
      .getElementById("modal-login-password")
      .value.trim();
    const remember = document.getElementById("remember-me").checked;

    if (!username || !password) {
      loginErrorModal.textContent = "Please enter your username and password.";
      return;
    }

    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, remember }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({ error: "Login failed" }));
      loginErrorModal.textContent = data.error || "Login failed";
      return;
    }

    closeAuthModal();
    await checkAuthAndUpdateNav();
    loadTasks();
  } catch (err) {
    loginErrorModal.textContent = "Technical error. Please try again.";
  }
}

async function doRegisterModal() {
  registerErrorModal.textContent = "";
  try {
    const username = document.getElementById("modal-reg-username").value.trim();
    const password = document.getElementById("modal-reg-password").value.trim();
    if (!username || !password) {
      registerErrorModal.textContent =
        "Please enter your username and password.";
      return;
    }
    if (password.length < 8) {
      registerErrorModal.textContent =
        "Password must be at least 8 characters.";
      return;
    }
    const code = registration.codeRequired
      ? registerCodeInput.value.trim()
      : "";
    if (registration.codeRequired && !code) {
      registerErrorModal.textContent = "Please enter your invite code.";
      return;
    }
    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, code }),
    });
    if (!res.ok) {
      const data = await res
        .json()
        .catch(() => ({ error: "Registration failed" }));
      registerErrorModal.textContent = data.error || "Registration failed";
      // The setting may have changed while the form was open.
      if (res.status === 400) loadRegistration();
      return;
    }
    registerCodeInput.value = "";
    closeAuthModal();
    await checkAuthAndUpdateNav();
    loadTasks();
  } catch {
    registerErrorModal.textContent = "Technical error. Please try again.";
  }
}

loginBtnModal.onclick = doLoginModal;
registerBtnModal.onclick = doRegisterModal;

const registerUsernameInput = document.getElementById("modal-reg-username");
const registerPasswordInput = document.getElementById("modal-reg-password");
if (registerUsernameInput && registerPasswordInput && registerBtnModal) {
  [registerUsernameInput, registerPasswordInput, registerCodeInput].forEach((el) => {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        registerBtnModal.click();
      }
    });
  });
}

const loginUsernameInput = document.getElementById("modal-login-username");
const loginPasswordInput = document.getElementById("modal-login-password");
if (loginUsernameInput && loginPasswordInput && loginBtnModal) {
  [loginUsernameInput, loginPasswordInput].forEach((el) => {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        loginBtnModal.click();
      }
    });
  });
}

const taskTextInput = document.getElementById("new-task");
const priorityInput = document.getElementById("priority");
const deadlineInput = document.getElementById("due-date");
const categoryInput = document.getElementById("category");
const addBtn = document.getElementById("add-task-btn");

async function addTask() {
  try {
    const taskText = taskTextInput.value.trim();
    const taskPriority = priorityInput.value;
    const taskDeadline = deadlineInput.value;
    const taskCategory = categoryInput.value;

    if (!taskText) return;

    const response = await apiFetch("/api/tasks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        taskText: taskText,
        priority: taskPriority ? taskPriority : "Low",
        deadline: toIsoDeadline(taskDeadline),
        category: taskCategory ? taskCategory : "No Category",
      }),
    });

    if (response.status === 413) return showStorageFull(response);
    if (!response.ok) throw new Error("Failed to add task");

    taskTextInput.value = "";
    priorityInput.value = "";
    deadlineInput.value = "";
    categoryInput.value = "";
    loadTasks();
    showNotification("✅ Task Added!");
    taskTextInput.focus();
  } catch {
    alert("Could not add task. Please try again.");
  }
}

addBtn.onclick = addTask;

taskTextInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addBtn.click();
  }
});

function showEditModal(onSave, onCancel, onContinue) {
  const modal = document.getElementById("save-modal");
  modal.style.display = "flex";
  const saveBtn = document.getElementById("save-modal-save");
  const cancelBtn = document.getElementById("save-modal-cancel");
  const continueBtn = document.getElementById("save-modal-continue");

  saveBtn.onclick = null;
  cancelBtn.onclick = null;
  continueBtn.onclick = null;

  saveBtn.onclick = () => {
    modal.style.display = "none";
    onSave?.();
  };
  cancelBtn.onclick = () => {
    modal.style.display = "none";
    onCancel?.();
  };
  continueBtn.onclick = () => {
    modal.style.display = "none";
    onContinue?.();
  };
}

sortByIdCheckbox.onchange = () => {
  if (sortByIdCheckbox.checked) {
    sortByPriorityCheckbox.checked = false;
    sortByCategoryCheckbox.checked = false;
  }
  loadTasks();
};

sortByPriorityCheckbox.onchange = () => {
  if (sortByPriorityCheckbox.checked) {
    sortByIdCheckbox.checked = false;
    sortByCategoryCheckbox.checked = false;
  }
  loadTasks();
};

sortByCategoryCheckbox.onchange = () => {
  if (sortByCategoryCheckbox.checked) {
    sortByIdCheckbox.checked = false;
    sortByPriorityCheckbox.checked = false;
  }
  loadTasks();
};

let notificationTimer;

function showNotification(message) {
  const notification = document.getElementById("notification");
  notification.innerText = message;
  notification.classList.remove("hide-notification");
  clearTimeout(notificationTimer);
  notificationTimer = setTimeout(() => {
    notification.classList.add("hide-notification");
  }, 3000);
}

function showSpinner() {
  const overlay = document.getElementById("loading-overlay");
  if (overlay) overlay.classList.remove("hidden");
}

function hideSpinner() {
  const overlay = document.getElementById("loading-overlay");
  if (overlay) overlay.classList.add("hidden");
}
