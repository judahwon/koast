import { FormSuccess, inputClass, labelClass, submitClass } from '@/components/common/FormParts';
import { K_EM_INQUIRY_OPTIONS } from '@/data/products';
import { WEB3FORMS_ACCESS_KEY, useWeb3Form } from '@/hooks/useWeb3Form';

const legendClass = 'mb-3 block text-sm font-medium text-content-secondary';
const choiceClass = 'flex cursor-pointer items-center justify-center rounded-lg border border-line-secondary bg-surface-primary px-4 py-3 text-center text-sm font-semibold text-content-secondary transition-colors hover:border-line-info has-checked:border-line-info has-checked:bg-interactive-selected has-checked:text-content-interactive-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-line-focus-ring';

interface ChoiceGroupProps {
  legend: string;
  name: string;
  options: string[];
  type?: 'radio' | 'checkbox';
  required?: boolean;
}

function ChoiceGroup({ legend, name, options, type = 'radio', required = false }: ChoiceGroupProps) {
  return (
    <fieldset>
      <legend className={legendClass}>{legend}</legend>
      <div className={'grid grid-cols-2 gap-3 sm:grid-cols-4'}>
        {options.map((option) => (
          <label key={option} className={choiceClass}>
            <input type={type} name={name} value={option} required={required} className={'sr-only'} />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function EmInquiryForm() {
  const { status, errorMessage, handleSubmit, reset } = useWeb3Form();

  if (status === 'success') {
    return (
      <FormSuccess
        title={'도입 문의가 접수되었습니다.'}
        message={'선택하신 구성을 확인한 뒤 담당자가 연락드리겠습니다.'}
        actionLabel={'다시 작성하기'}
        onReset={reset}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className={'rounded-2xl border border-line-secondary bg-surface-primary p-6 sm:p-10'}>
      <input type={'hidden'} name={'access_key'} value={WEB3FORMS_ACCESS_KEY} />
      <input type={'hidden'} name={'subject'} value={'K-EM 도입 문의'} />
      <input type={'hidden'} name={'from_name'} value={'한국해양기상기술 K-EM 문의'} />

      <p className={'text-lg font-bold text-content-primary'}>{'1. 필요한 구성'}</p>
      <div className={'mt-6 space-y-6'}>
        <ChoiceGroup legend={'제품 *'} name={'제품'} options={K_EM_INQUIRY_OPTIONS.tiers} required />
        <ChoiceGroup legend={'영상 저장 기간'} name={'저장 기간'} options={K_EM_INQUIRY_OPTIONS.storagePeriods} />
        <ChoiceGroup legend={'업종'} name={'업종'} options={K_EM_INQUIRY_OPTIONS.fisheryTypes} />
        <ChoiceGroup legend={'도입 목적 (여러 개 선택 가능)'} name={'도입 목적'} options={K_EM_INQUIRY_OPTIONS.purposes} type={'checkbox'} />
        <ChoiceGroup legend={'설치 희망 시기'} name={'설치 희망 시기'} options={K_EM_INQUIRY_OPTIONS.installTimings} />

        <div className={'grid gap-6 md:grid-cols-2'}>
          <div>
            <label htmlFor={'em-vessels'} className={labelClass}>{'설치 선박 수'}</label>
            <input type={'number'} id={'em-vessels'} name={'설치 선박 수'} min={1} className={inputClass} />
          </div>
          <div>
            <label htmlFor={'em-area'} className={labelClass}>{'주 조업 해역'}</label>
            <input type={'text'} id={'em-area'} name={'주 조업 해역'} className={inputClass} />
          </div>
        </div>
      </div>

      <p className={'mt-12 border-t border-line-secondary pt-10 text-lg font-bold text-content-primary'}>{'2. 연락받으실 분'}</p>
      <div className={'mt-6 grid gap-6 md:grid-cols-2'}>
        <div>
          <label htmlFor={'em-company'} className={labelClass}>{'선사명 *'}</label>
          <input type={'text'} id={'em-company'} name={'선사명'} required className={inputClass} />
        </div>
        <div>
          <label htmlFor={'em-name'} className={labelClass}>{'담당자 *'}</label>
          <input type={'text'} id={'em-name'} name={'name'} required className={inputClass} />
        </div>
        <div>
          <label htmlFor={'em-email'} className={labelClass}>{'이메일 *'}</label>
          <input type={'email'} id={'em-email'} name={'email'} required className={inputClass} />
        </div>
        <div>
          <label htmlFor={'em-phone'} className={labelClass}>{'연락처'}</label>
          <input type={'tel'} id={'em-phone'} name={'연락처'} className={inputClass} />
        </div>
      </div>

      <div className={'mt-6'}>
        <label htmlFor={'em-message'} className={labelClass}>{'추가로 전하실 내용'}</label>
        <textarea id={'em-message'} name={'message'} rows={4} className={`${ inputClass } resize-y`} />
      </div>

      <div className={'mt-8 flex items-start gap-3 rounded-lg bg-surface-subtle p-4'}>
        <input type={'checkbox'} id={'em-privacy'} name={'privacy'} required className={'mt-1 size-4 shrink-0 rounded-sm border-line-secondary accent-interactive-primary'} />
        <label htmlFor={'em-privacy'} className={'text-sm text-content-secondary'}>
          {'개인정보 수집 및 이용에 동의합니다. 문의 처리 목적 외에는 사용하지 않습니다. *'}
        </label>
      </div>

      {status === 'error' && (
        <p className={'mt-4 text-sm text-content-danger'}>{errorMessage}</p>
      )}

      <div className={'mt-8'}>
        <button type={'submit'} disabled={status === 'submitting'} className={`${ submitClass } w-full sm:w-auto sm:min-w-56`}>
          {status === 'submitting' ? '전송 중...' : '구성 문의 보내기'}
        </button>
      </div>
    </form>
  );
}
