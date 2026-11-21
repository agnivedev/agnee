import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { QuotaBar } from '@/components/QuotaBar';
import { planLabel } from '@/lib/plan';
import { Field, FieldGrid, SettingCard, TextField } from './parts';
import { useDirtySection, useFormState } from './dirty';

type Company = {
  plan?: string;
  planStatus?: string;
  aiMessageLimit?: number;
  aiMessageCount?: number;
  trialEndsAt?: string | null;
  maxUsers?: number;
  maxWhatsapp?: number;
  usage?: { currentUsers?: number; currentWhatsapp?: number };
  knowledgeClient?: string;
  paymentMethod?: string;
  paymentLink?: string;
  bankName?: string;
  bankAccount?: string;
  bankHolder?: string;
  paymentNotes?: string;
};

type PaymentMethod = 'none' | 'link' | 'bank_transfer' | 'both';

export function PlanAndPayment() {
  const { t } = useI18n();
  const [company, setCompany] = useState<Company | null>(null);
  const form = useFormState<{ method: PaymentMethod; link: string; bankName: string; bankAccount: string; bankHolder: string; notes: string }>({
    method: 'none', link: '', bankName: '', bankAccount: '', bankHolder: '', notes: '',
  });
  const { method, link, bankName, bankAccount, bankHolder, notes } = form.values;

  useEffect(() => {
    void api<Company>('/v1/admin/company')
      .then((data) => {
        setCompany(data);
        form.load({
          method: (data.paymentMethod as PaymentMethod) || 'none',
          link: data.paymentLink || '',
          bankName: data.bankName || '',
          bankAccount: data.bankAccount || '',
          bankHolder: data.bankHolder || '',
          notes: data.paymentNotes || '',
        });
      })
      .catch(() => {
        /* the session guard above already handles a signed-out state */
      });
  }, []);

  // Plafon 0 berarti tanpa batas — bukan 500 seperti tebakan lama di sini.
  const limit = company?.aiMessageLimit ?? 0;
  const count = company?.aiMessageCount ?? 0;
  const plan = planLabel(company?.plan);
  const { dateLocale } = useI18n();
  const trialEnds = company?.planStatus === 'trial' && company.trialEndsAt
    ? new Date(company.trialEndsAt).toLocaleDateString(dateLocale, { day: 'numeric', month: 'long', year: 'numeric' })
    : null;

  // 'both' shows both groups at once — a company may take a checkout link and a
  // bank transfer side by side.
  const usesLink = method === 'link' || method === 'both';
  const usesBank = method === 'bank_transfer' || method === 'both';

  async function savePayment() {
    const snapshot = form.values;
    {
      await api('/v1/admin/company', {
        method: 'PATCH',
        body: {
          paymentMethod: method,
          // Checking against 'link'/'bank_transfer' exactly would save both
          // groups empty whenever the supervisor picks "both".
          paymentLink: usesLink ? link.trim() : '',
          bankName: usesBank ? bankName.trim() : '',
          bankAccount: usesBank ? bankAccount.trim() : '',
          bankHolder: usesBank ? bankHolder.trim() : '',
          paymentNotes: notes.trim(),
        },
      });
      form.commit(snapshot);
    }
  }
  useDirtySection('payment', t('settings.paymentTitle'), form.dirty, savePayment, form.reset);

  return (
    <>
      <SettingCard
        id="planSection"
        eyebrow={t('settings.planEyebrow')}
        title={t('settings.planTitle')}
        badge={`${plan} · ${company?.planStatus || 'beta'}`}
      >
        {/* Hanya-baca: paket dan plafonnya diubah tim Agnee dari konsol
            platform. Semua plafon tampil di sini, bukan cuma kuota AI. */}
        <div className="mb-5 grid gap-4 sm:grid-cols-3">
          <div>
            <p className="mb-1.5 font-mono text-[10px] tracking-[.1em] text-muted uppercase">{t('settings.quotaAi')}</p>
            <QuotaBar used={count} limit={limit} />
          </div>
          <div>
            <p className="mb-1.5 font-mono text-[10px] tracking-[.1em] text-muted uppercase">{t('settings.quotaUsers')}</p>
            <QuotaBar used={company?.usage?.currentUsers ?? 0} limit={company?.maxUsers ?? 0} />
          </div>
          <div>
            <p className="mb-1.5 font-mono text-[10px] tracking-[.1em] text-muted uppercase">{t('settings.quotaWhatsapp')}</p>
            <QuotaBar used={company?.usage?.currentWhatsapp ?? 0} limit={company?.maxWhatsapp ?? 0} />
          </div>
        </div>
        {trialEnds ? <p className="mb-4 text-[13px] text-muted">{t('settings.trialEndsOn', { date: trialEnds })}</p> : null}

        <FieldGrid>
          <TextField label={t('settings.knowledgeClient')} value={company?.knowledgeClient || '—'} disabled readOnly />
        </FieldGrid>
      </SettingCard>

      <SettingCard id="paymentSection" eyebrow={t('settings.paymentEyebrow')} title={t('settings.paymentTitle')}>
        <FieldGrid>
          <Field label={t('settings.paymentMethod')}>
            <select
              value={method}
              onChange={(event) => form.set({ method: event.target.value as PaymentMethod })}
              className="w-full rounded-app border border-input bg-white/60 px-3 py-2.5 text-sm outline-none focus:border-green"
            >
              <option value="none">{t('settings.paymentNone')}</option>
              <option value="link">{t('settings.paymentLinkOption')}</option>
              <option value="bank_transfer">{t('settings.paymentBankOption')}</option>
              <option value="both">{t('settings.paymentBothOption')}</option>
            </select>
          </Field>

          {usesLink ? (
            <TextField
              label={t('settings.paymentLinkLabel')}
              type="url"
              maxLength={500}
              value={link}
              placeholder="https://app.mayar.id/pl/..."
              onChange={(event) => form.set({ link: event.target.value })}
            />
          ) : null}

          {usesBank ? (
            <>
              <TextField
                label={t('settings.bankName')}
                maxLength={100}
                value={bankName}
                placeholder="BCA / BRI / Mandiri"
                onChange={(event) => form.set({ bankName: event.target.value })}
              />
              <TextField
                label={t('settings.bankAccount')}
                maxLength={50}
                value={bankAccount}
                placeholder="1234567890"
                onChange={(event) => form.set({ bankAccount: event.target.value })}
              />
              <TextField
                label={t('settings.bankHolder')}
                maxLength={100}
                value={bankHolder}
                placeholder="PT Nama Perusahaan"
                onChange={(event) => form.set({ bankHolder: event.target.value })}
              />
            </>
          ) : null}

          <TextField
            label={t('settings.paymentNotes')}
            maxLength={500}
            value={notes}
            placeholder={t('settings.paymentNotesPlaceholder')}
            onChange={(event) => form.set({ notes: event.target.value })}
            className="md:col-span-2"
          />
        </FieldGrid>

      </SettingCard>
    </>
  );
}
