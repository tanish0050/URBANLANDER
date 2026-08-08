const enquiryForm = document.getElementById('enquiryForm');
const footerForm = document.getElementById('footerForm');
const enquiryModal = document.getElementById('enquiryModal');
const enquiryModalTitle = document.getElementById('enquiryModalTitle');
const enquiryModalMessage = document.getElementById('enquiryModalMessage');
const enquiryStatus = document.getElementById('enquiryStatus');

function setEnquiryStatus(message, isError = false) {
  if (!enquiryStatus) return;
  enquiryStatus.textContent = message;
  enquiryStatus.classList.add('is-visible');
  enquiryStatus.classList.toggle('is-error', isError);
}

function showEnquiryModal(title, message) {
  enquiryModalTitle.textContent = title;
  enquiryModalMessage.textContent = message;
  enquiryModal.classList.add('is-open');
  enquiryModal.setAttribute('aria-hidden', 'false');
}

function closeEnquiryModal() {
  enquiryModal.classList.remove('is-open');
  enquiryModal.setAttribute('aria-hidden', 'true');
}

document.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', closeEnquiryModal));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && enquiryModal.classList.contains('is-open')) closeEnquiryModal();
});

async function submitEnquiry(payload) {
  const response = await fetch('http://localhost:3000/api/enquiry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.message || 'Failed to submit enquiry.');
  }

  return result;
}

if (enquiryForm) {
  enquiryForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const payload = {
      name: document.getElementById('name').value.trim(),
      phone: document.getElementById('phone').value.trim(),
      loanType: document.getElementById('loanType').value,
      amount: document.getElementById('amount').value.trim(),
      message: document.getElementById('message').value.trim(),
    };

    try {
      await submitEnquiry(payload);
      enquiryForm.reset();
      setEnquiryStatus('? Enquiry submitted successfully. We will contact you shortly.');
      showEnquiryModal('Enquiry submitted!', 'Thank you for reaching out. Our loan advisor will contact you shortly.');
    } catch (error) {
      setEnquiryStatus(error.message || 'Unable to submit enquiry. Please try again.', true);
      showEnquiryModal('Unable to submit enquiry', error.message || 'Please try again in a moment.');
    }
  });
}

if (footerForm) {
  footerForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const payload = {
      name: document.getElementById('footerName').value.trim(),
      email: document.getElementById('footerEmail').value.trim(),
      phone: document.getElementById('footerPhone').value.trim(),
      message: document.getElementById('footerMessage').value.trim(),
      loanType: 'Quick Request',
      amount: 'Not specified',
    };

    try {
      await submitEnquiry(payload);
      footerForm.reset();
      showEnquiryModal('Request submitted!', 'Thank you for reaching out. Our loan advisor will contact you shortly.');
    } catch (error) {
      setEnquiryStatus(error.message || 'Unable to submit enquiry. Please try again.', true);
      showEnquiryModal('Unable to submit enquiry', error.message || 'Please try again in a moment.');
    }
  });
}
