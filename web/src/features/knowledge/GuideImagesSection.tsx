import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, messageFromError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useConfirm } from '@/components/ui/confirm';
import { Button } from '@/components/ui/button';

/**
 * Koleksi gambar panduan (screenshot) per company. AI boleh mengirim gambar
 * yang aktif lewat alat kirim_gambar saat situasinya cocok dengan "Kapan dipakai".
 */
type GuideImage = {
  id: string;
  title: string;
  whenToUse: string | null;
  caption: string | null;
  mimeType: string;
  sizeBytes: number;
  isActive: boolean;
  createdAt: string;
};

const MAX_BYTES = 3 * 1024 * 1024;
const ACCEPT = 'image/png,image/jpeg,image/webp';

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function UploadForm({ onSaved }: { onSaved: () => void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [whenToUse, setWhenToUse] = useState('');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formKey, setFormKey] = useState(0);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!file) return setError(t('guide.needFile'));
    if (file.size > MAX_BYTES) return setError(t('guide.tooBig'));
    if (!title.trim()) return setError(t('guide.needTitle'));
    setBusy(true);
    try {
      const data = await readAsBase64(file);
      await api('/v1/guide-images', { method: 'POST', body: { title, whenToUse, caption, mimeType: file.type, data } });
      setFile(null); setTitle(''); setWhenToUse(''); setCaption(''); setFormKey((n) => n + 1);
      onSaved();
    } catch (caught) {
      setError(messageFromError(caught, t('guide.saveFailed')));
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full rounded-lg border border-border bg-white px-3 py-2 text-[13px]';
  return (
    <form key={formKey} onSubmit={submit} className="mb-6 grid gap-3 rounded-xl border border-border bg-white p-4">
      <h2 className="m-0 text-[15px]">{t('guide.addTitle')}</h2>
      <label className="grid gap-1 text-[13px]">
        <span>{t('guide.file')}</span>
        <input type="file" accept={ACCEPT} onChange={(event) => setFile(event.target.files?.[0] || null)} />
      </label>
      <label className="grid gap-1 text-[13px]">
        <span>{t('guide.titleLabel')}</span>
        <input className={field} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t('guide.titlePlaceholder')} />
      </label>
      <label className="grid gap-1 text-[13px]">
        <span>{t('guide.whenLabel')}</span>
        <textarea className={field} rows={2} maxLength={500} value={whenToUse} onChange={(event) => setWhenToUse(event.target.value)} placeholder={t('guide.whenPlaceholder')} />
      </label>
      <label className="grid gap-1 text-[13px]">
        <span>{t('guide.captionLabel')}</span>
        <textarea className={field} rows={2} maxLength={500} value={caption} onChange={(event) => setCaption(event.target.value)} placeholder={t('guide.captionPlaceholder')} />
      </label>
      {error ? <p role="alert" className="m-0 text-[13px] text-danger">{error}</p> : null}
      <div><Button type="submit" size="sm" disabled={busy}>{busy ? t('guide.saving') : t('guide.save')}</Button></div>
    </form>
  );
}

function ImageRow({ image, onChanged }: { image: GuideImage; onChanged: () => void }) {
  const { t } = useI18n();
  const dialog = useConfirm();

  async function patch(body: Partial<GuideImage>) {
    try {
      await api(`/v1/guide-images/${image.id}`, { method: 'PATCH', body });
      onChanged();
    } catch (caught) {
      void dialog.error(caught);
    }
  }

  async function remove() {
    const ok = await dialog.confirm({ title: t('guide.deleteTitle'), message: t('guide.deleteCopy'), confirmLabel: t('guide.delete'), danger: true });
    if (!ok) return;
    try {
      await api(`/v1/guide-images/${image.id}`, { method: 'DELETE' });
      onChanged();
    } catch (caught) {
      void dialog.error(caught);
    }
  }

  return (
    <li className="flex gap-4 rounded-xl border border-border bg-white p-3">
      <a href={`/v1/guide-images/${image.id}/file`} target="_blank" rel="noreferrer" className="shrink-0">
        <img src={`/v1/guide-images/${image.id}/file`} alt={image.title} className="h-24 w-24 rounded-lg border border-border object-cover" loading="lazy" />
      </a>
      <div className="min-w-0 flex-1 text-[13px]">
        <p className="m-0 font-medium text-ink">{image.title}</p>
        {image.whenToUse ? <p className="mt-1 mb-0 text-muted">{t('guide.whenShort')}: {image.whenToUse}</p> : null}
        {image.caption ? <p className="mt-1 mb-0 text-muted">{t('guide.captionShort')}: {image.caption}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={image.isActive} onChange={(event) => void patch({ isActive: event.target.checked })} />
            <span>{t('guide.active')}</span>
          </label>
          <Button variant="outline" size="sm" onClick={() => void remove()}>{t('guide.delete')}</Button>
        </div>
      </div>
    </li>
  );
}

export function GuideImagesSection() {
  const { t } = useI18n();
  const [images, setImages] = useState<GuideImage[] | null>(null);
  const [limit, setLimit] = useState(60);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api<{ images: GuideImage[]; limit: number }>('/v1/guide-images');
      setImages(result.images);
      setLimit(result.limit);
      setError('');
    } catch (caught) {
      setError(messageFromError(caught, t('guide.loadFailed')));
    }
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="max-w-3xl">
      <p className="mt-0 mb-4 text-sm text-muted">{t('guide.intro')}</p>
      <UploadForm onSaved={() => void load()} />
      {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
      {images === null && !error ? <p className="text-[13px] text-muted">{t('guide.loading')}</p> : null}
      {images && images.length === 0 ? <p className="text-[13px] text-muted">{t('guide.empty')}</p> : null}
      {images && images.length > 0 ? (
        <>
          <p className="mb-2 text-[12px] text-muted">{images.length} / {limit}</p>
          <ul className="m-0 grid list-none gap-3 p-0">
            {images.map((image) => <ImageRow key={image.id} image={image} onChanged={() => void load()} />)}
          </ul>
        </>
      ) : null}
    </div>
  );
}
