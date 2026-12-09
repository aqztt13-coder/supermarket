import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import type { CustomerSummaryRecord } from '../../../shared/types/sales';
import { apiRequest, ApiClientError } from '../../api/httpClient';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';

interface QuickCustomerDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (customer: CustomerSummaryRecord) => void;
}

export function QuickCustomerDialog({ open, onClose, onCreated }: QuickCustomerDialogProps) {
  const [nameAr, setNameAr] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [creditLimit, setCreditLimit] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setNameAr('');
    setPhone('');
    setAddress('');
    setCreditLimit('0');
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = nameAr.trim();
    if (trimmedName.length < 2) {
      setError('يرجى إدخال اسم العميل (حرفان على الأقل).');
      return;
    }

    const parsedLimit = Number.parseInt(creditLimit.trim() || '0', 10);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
      setError('الحد الائتماني يجب أن يكون رقماً صحيحاً غير سالب.');
      return;
    }

    setSaving(true);
    try {
      const created = await apiRequest<CustomerSummaryRecord>('/api/pos/customers', {
        method: 'POST',
        body: {
          nameAr: trimmedName,
          phone: phone.trim() || null,
          address: address.trim() || null,
          creditLimitIqd: parsedLimit,
        },
      });
      resetForm();
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'تعذر تسجيل العميل.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="إضافة عميل جديد سريعاً"
      subtitle="سيتم اختيار العميل مباشرة في الفاتورة الحالية بعد الحفظ."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        <Input
          label="اسم العميل *"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
          placeholder="مثال: علي حسين الجبوري"
          required
          autoFocus
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="رقم الهاتف"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="مثال: 07701234567"
          />
          <Input
            label="الحد الائتماني (د.ع)"
            type="number"
            min={0}
            step={1000}
            value={creditLimit}
            onChange={(e) => setCreditLimit(e.target.value)}
            helperText="0 يعني بدون حد أقصى للآجل"
          />
        </div>

        <Input
          label="العنوان"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="العنوان أو المنطقة (اختياري)"
        />

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={handleClose}>
            إلغاء
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={saving}
            icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            حفظ واختيار العميل
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
