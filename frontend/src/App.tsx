import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { API_BASE, request, summarize, type Status, type Task } from "./api";
const Diagnostics = lazy(() => import("./Diagnostics"));
const labels: Record<Status, string> = {
  pending: "Pending",
  in_progress: "In progress",
  completed: "Completed",
};
const blank = { title: "", description: "", status: "pending" as Status };

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState(blank);
  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setTasks((await request<{ tasks: Task[] }>("/tasks")).tasks);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load tasks");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function mutate(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save changes");
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent) {
    event.preventDefault();
    void mutate(async () => {
      const { task } = await request<{ task: Task }>(
        editing === null ? "/tasks" : `/tasks/${editing}`,
        {
          method: editing === null ? "POST" : "PATCH",
          body: JSON.stringify(form),
        },
      );
      setTasks((previous) =>
        editing === null
          ? [task, ...previous]
          : previous.map((t) => (t.id === task.id ? task : t)),
      );
      setEditing(null);
      setForm(blank);
    });
  }
  const stats = summarize(tasks);
  const visible = tasks.filter(
    (task) => filter === "all" || task.status === filter,
  );
  return (
    <main>
      <header>
        <div className="brand">
          <span className="brand-icon">✓</span> TASK LAB
        </div>
        <span className="subtitle">Platform engineering playground</span>
      </header>
      <section className="intro">
        <span className="eyebrow">SMALL TASKS. PRACTICAL LEARNING.</span>
        <h1>A little order for your lab.</h1>
        <p>
          Track your next steps, then explore the infrastructure underneath.
        </p>
      </section>
      <section className="stats" aria-label="Task statistics">
        {Object.entries(stats).map(([key, value]) => (
          <div key={key}>
            <strong>{loading ? "—" : value}</strong>
            <span>
              {key === "total" ? "Total tasks" : labels[key as Status]}
            </span>
          </div>
        ))}
      </section>
      {error && (
        <div className="error" role="alert">
          {error}{" "}
          <button disabled={busy || loading} onClick={() => void refresh()}>
            Reload tasks
          </button>
        </div>
      )}
      <div className="workspace">
        <section className="task-list" aria-labelledby="tasks-heading">
          <div className="section-heading">
            <h2 id="tasks-heading">Your tasks</h2>
            <button onClick={() => void refresh()} disabled={busy || loading}>
              Refresh
            </button>
          </div>
          <div className="filters" aria-label="Filter by status">
            {(["all", "pending", "in_progress", "completed"] as const).map(
              (status) => (
                <button
                  key={status}
                  aria-pressed={filter === status}
                  onClick={() => setFilter(status)}
                >
                  {status === "all" ? "All tasks" : labels[status]}
                </button>
              ),
            )}
          </div>
          {loading ? (
            <p role="status" className="empty">
              Loading tasks…
            </p>
          ) : visible.length === 0 ? (
            <p className="empty">
              {error
                ? "Tasks could not be loaded. Try reloading."
                : "No tasks here yet. Add a task or choose another filter."}
            </p>
          ) : (
            <ul>
              {visible.map((task) => (
                <li key={task.id}>
                  <div className="section-heading">
                    <h3>{task.title}</h3>
                    <span className={`pill ${task.status}`}>
                      {labels[task.status]}
                    </span>
                  </div>
                  <p className="description">
                    {task.description || "No description"}
                  </p>
                  <small>
                    Updated {new Date(task.updated_at).toLocaleString()}
                  </small>
                  <div className="actions">
                    {task.status !== "completed" && (
                      <button
                        disabled={busy || loading}
                        onClick={() =>
                          void mutate(async () => {
                            const result = await request<{ task: Task }>(
                              `/tasks/${task.id}`,
                              {
                                method: "PATCH",
                                body: JSON.stringify({ status: "completed" }),
                              },
                            );
                            setTasks((previous) =>
                              previous.map((t) =>
                                t.id === task.id ? result.task : t,
                              ),
                            );
                          })
                        }
                      >
                        Complete
                      </button>
                    )}
                    <button
                      disabled={busy || loading}
                      onClick={() => {
                        setEditing(task.id);
                        setForm({
                          title: task.title,
                          description: task.description,
                          status: task.status,
                        });
                        document.getElementById("title")?.focus();
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="danger"
                      disabled={busy || loading}
                      onClick={() => {
                        if (window.confirm(`Delete “${task.title}”?`))
                          void mutate(async () => {
                            await request(`/tasks/${task.id}`, {
                              method: "DELETE",
                            });
                            setTasks((previous) =>
                              previous.filter((t) => t.id !== task.id),
                            );
                            if (editing === task.id) {
                              setEditing(null);
                              setForm(blank);
                            }
                          });
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="editor" aria-labelledby="editor-heading">
          <h2 id="editor-heading">
            {editing === null ? "Add a task" : "Edit task"}
          </h2>
          <p>Keep the next step small and clear.</p>
          <form onSubmit={save}>
            <fieldset disabled={busy || loading}>
              <label htmlFor="title">Title</label>
              <input
                id="title"
                required
                maxLength={200}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="What’s next?"
              />
              <label htmlFor="description">
                Description <span>(optional)</span>
              </label>
              <textarea
                id="description"
                maxLength={5000}
                rows={5}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="Add a few useful details…"
              />
              <label htmlFor="status">Status</label>
              <select
                id="status"
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as Status })
                }
              >
                {Object.entries(labels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                className="primary"
                type="submit"
                disabled={!form.title.trim()}
              >
                {busy
                  ? "Saving…"
                  : editing === null
                    ? "Create task"
                    : "Save changes"}
              </button>
              {editing !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setForm(blank);
                  }}
                >
                  Cancel edit
                </button>
              )}
            </fieldset>
          </form>
        </section>
      </div>
      {import.meta.env.DEV &&
        import.meta.env.VITE_ENABLE_LAB_PANEL === "true" && (
          <Suspense fallback={<p>Loading lab tools…</p>}>
            <Diagnostics />
          </Suspense>
        )}
      <footer>
        Personal infrastructure training <span>API: {API_BASE}</span>
      </footer>
    </main>
  );
}
