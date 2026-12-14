import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardList, Plus, Ticket, Trash2 } from 'lucide-react';
import {
  createDiscordForm,
  createDiscordTicket,
  deleteDiscordForm,
  fetchDiscordForms,
  fetchDiscordTickets,
  submitDiscordForm,
  updateDiscordTicket,
  type ServerItem,
} from '../lib/api';
import { ServerGate } from '../components/ServerGate';
import { ChannelField } from '../components/ChannelField';

export function TicketsFormsPage() {
  return (
    <ServerGate
      title="Tickets & Forms"
      description="Kelola sistem tiket bantuan staf serta form pertanyaan komunitas yang terhubung ke Discord."
    >
      {(server) => <TicketsFormsInner server={server} />}
    </ServerGate>
  );
}

function TicketsFormsInner({ server }: { server: ServerItem }) {
  const [tab, setTab] = useState<'tickets' | 'forms'>('tickets');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Tickets &amp; Forms</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Server aktif: <span className="font-medium text-neutral-200">{server.name}</span>
        </p>
      </div>

      <div className="flex gap-2 border-b border-neutral-800 pb-3">
        <button
          type="button"
          onClick={() => setTab('tickets')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium ${
            tab === 'tickets'
              ? 'bg-emerald-500 text-neutral-950'
              : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
          }`}
        >
          <Ticket className="h-3.5 w-3.5" />
          Tickets
        </button>
        <button
          type="button"
          onClick={() => setTab('forms')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium ${
            tab === 'forms'
              ? 'bg-emerald-500 text-neutral-950'
              : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          Forms
        </button>
      </div>

      {tab === 'tickets' ? <TicketsTab server={server} /> : <FormsTab server={server} />}
    </div>
  );
}

function TicketsTab({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['discord-tickets', server.id],
    queryFn: () => fetchDiscordTickets(server.id),
  });

  const [title, setTitle] = useState('');
  const [channelId, setChannelId] = useState('');

  const createMutation = useMutation({
    mutationFn: () => createDiscordTicket(server.id, { title, channelId: channelId || null }),
    onSuccess: () => {
      setTitle('');
      queryClient.invalidateQueries({ queryKey: ['discord-tickets', server.id] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'open' | 'closed' }) =>
      updateDiscordTicket(server.id, id, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['discord-tickets', server.id] }),
  });

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) createMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-neutral-100">Buat Tiket Bantuan Baru</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">Judul Tiket</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Laporan Bug / Bantuan Role"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </div>
          <ChannelField
            serverId={server.id}
            value={channelId}
            onChange={setChannelId}
            label="Channel Tiket (Opsional)"
            required={false}
          />
        </div>
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Buka Tiket
        </button>
      </form>

      <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-neutral-900/60">
        {(data?.tickets ?? []).length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500">Belum ada tiket pada server ini.</div>
        ) : (
          (data?.tickets ?? []).map((t) => (
            <div key={t.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-emerald-400">#{t.ticketNumber}</span>
                  <span className="text-sm font-semibold text-neutral-100">{t.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      t.status === 'open'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {t.status}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-neutral-500">
                  Dibuka oleh @{t.openerUsername} · {new Date(t.createdAt).toLocaleString('id-ID')}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  statusMutation.mutate({
                    id: t.id,
                    status: t.status === 'open' ? 'closed' : 'open',
                  })
                }
                className="self-start sm:self-center rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-800"
              >
                {t.status === 'open' ? 'Tutup Tiket' : 'Buka Kembali'}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function FormsTab({ server }: { server: ServerItem }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['discord-forms', server.id],
    queryFn: () => fetchDiscordForms(server.id),
  });

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [destinationChannelId, setDestinationChannelId] = useState('');
  const [questionsText, setQuestionsText] = useState('Nama / Username Discord\nAlasan bergabung atau melamar');
  const [feedback, setFeedback] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      createDiscordForm(server.id, {
        title,
        description: description || null,
        destinationChannelId: destinationChannelId || null,
        questions: questionsText
          .split('\n')
          .map((q) => q.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setFeedback('Form berhasil dibuat.');
      queryClient.invalidateQueries({ queryKey: ['discord-forms', server.id] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (formId: number) => deleteDiscordForm(server.id, formId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['discord-forms', server.id] }),
  });

  const testSubmitMutation = useMutation({
    mutationFn: ({ formId, count }: { formId: number; count: number }) =>
      submitDiscordForm(server.id, formId, {
        answers: Array.from({ length: count }, (_, idx) => `Jawaban uji coba #${idx + 1}`),
      }),
    onSuccess: (res) => {
      setFeedback(
        `Uji kirim form tersimpan (#${res.submissionId})${
          res.forwardedToDiscord ? ' dan terkirim ke channel Discord.' : '.'
        }`
      );
      queryClient.invalidateQueries({ queryKey: ['discord-forms', server.id] });
    },
  });

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {feedback}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFeedback(null);
          createMutation.mutate();
        }}
        className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-neutral-100">Buat Form Komunitas</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">Judul Form</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Pendaftaran Moderator Server"
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
            />
          </div>
          <ChannelField
            serverId={server.id}
            value={destinationChannelId}
            onChange={setDestinationChannelId}
            label="Channel Hasil Form (Opsional)"
            required={false}
          />
        </div>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Deskripsi singkat form (opsional)"
          className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
        />
        <div>
          <label className="block text-xs font-medium text-neutral-300 mb-1.5">
            Daftar Pertanyaan (satu pertanyaan per baris)
          </label>
          <textarea
            rows={3}
            required
            value={questionsText}
            onChange={(e) => setQuestionsText(e.target.value)}
            className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100"
          />
        </div>
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Simpan Form
        </button>
      </form>

      <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-neutral-900/60">
        {(data?.forms ?? []).length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500">Belum ada form komunitas.</div>
        ) : (
          (data?.forms ?? []).map((f) => (
            <div key={f.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-semibold text-neutral-100">{f.title}</div>
                <div className="text-xs text-neutral-400">
                  {f.questions.length} pertanyaan · {f.submissionCount} submission
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => testSubmitMutation.mutate({ formId: f.id, count: f.questions.length })}
                  className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                >
                  Uji Kirim
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(f.id)}
                  className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20"
                  aria-label="Hapus form"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
