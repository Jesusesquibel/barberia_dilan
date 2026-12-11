// Lógica interactiva para BARBER DILAN
document.addEventListener('DOMContentLoaded', () => {
  const galleryGrid = document.getElementById('galleryGrid');

  async function loadGalleryPhotos() {
    if (!galleryGrid) return;

    try {
      const response = await fetch('/api/gallery');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudieron cargar las fotos.');
      if (!Array.isArray(result.photos)) throw new Error('La respuesta de la galería no es válida.');
      if (!result.photos.length) return;

      const cards = result.photos.map(photo => {
        const card = document.createElement('article');
        card.className = 'gallery-item gallery-photo-item';
        card.dataset.category = photo.category;
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', `Ver foto: ${photo.title}`);

        const media = document.createElement('div');
        media.className = 'gallery-photo-media';
        const image = document.createElement('img');
        image.className = 'gallery-photo-image';
        image.src = photo.src;
        image.alt = photo.title;
        image.loading = 'lazy';
        media.appendChild(image);

        const caption = document.createElement('div');
        caption.className = 'gallery-photo-caption';
        const title = document.createElement('span');
        title.textContent = photo.title;
        const action = document.createElement('span');
        action.textContent = 'Ampliar →';
        caption.append(title, action);

        const openPhoto = () => openLightbox(photo.title, '', photo.src);
        card.addEventListener('click', openPhoto);
        card.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openPhoto();
          }
        });
        card.append(media, caption);
        return card;
      });

      galleryGrid.replaceChildren(...cards);
      const activeFilter = document.querySelector('.gallery-filter-btn.active');
      if (activeFilter) filterGallery(activeFilter.dataset.galleryCategory, activeFilter);
    } catch (error) {
      console.error('No se pudieron cargar las fotos de la galería:', error);
    }
  }

  loadGalleryPhotos();

  // Menú móvil
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const mobileMenu = document.getElementById('mobileMenu');

  if (mobileMenuBtn && mobileMenu) {
    mobileMenuBtn.addEventListener('click', () => {
      mobileMenu.classList.toggle('hidden');
    });

    mobileMenu.querySelectorAll('a').forEach(link => {
      link.addEventListener('click', () => mobileMenu.classList.add('hidden'));
    });
  }

  // Configurar la fecha mínima usando la zona horaria local
  const dateInput = document.getElementById('dateSelect');
  function getLocalDateString(date) {
    const currentDate = date || new Date();
    return [
      currentDate.getFullYear(),
      String(currentDate.getMonth() + 1).padStart(2, '0'),
      String(currentDate.getDate()).padStart(2, '0')
    ].join('-');
  }

  if (dateInput) {
    const today = getLocalDateString();
    dateInput.min = today;
    dateInput.value = today;
  }

  const serviceSelect = document.getElementById('serviceSelect');
  const bookingForm = document.getElementById('bookingForm');
  const timeSelect = document.getElementById('timeSelect');
  const summaryText = document.getElementById('summaryText');
  const availabilityMessage = document.getElementById('availabilityMessage');
  const bookingStatus = document.getElementById('bookingStatus');
  const submitButton = bookingForm && bookingForm.querySelector('button[type="submit"]');
  const timeOptions = timeSelect
    ? Array.from(timeSelect.options).filter(option => option.value)
    : [];
  let availabilityRequest = 0;
  let isSubmitting = false;
  let bookedTimes = new Set();
  let availabilityDate = '';

  function isTimePast(time, selectedDate) {
    if (selectedDate !== getLocalDateString()) return false;
    const match = time.match(/^(\d{2}):(\d{2}) (AM|PM)$/);
    if (!match) return false;

    const hour = (Number(match[1]) % 12) + (match[3] === 'PM' ? 12 : 0);
    const minutes = hour * 60 + Number(match[2]);
    const now = new Date();
    return minutes <= now.getHours() * 60 + now.getMinutes();
  }

  function updateTimeOptions() {
    timeOptions.forEach(option => {
      const isBooked = availabilityDate === dateInput.value && bookedTimes.has(option.value);
      const isPast = isTimePast(option.value, dateInput.value);
      option.disabled = isBooked || isPast;
      option.textContent = `${option.value}${isBooked ? ' — No disponible' : isPast ? ' — Hora pasada' : ''}`;
    });

    const selectedOption = timeOptions.find(option => option.value === timeSelect.value);
    if (selectedOption && selectedOption.disabled) {
      const firstAvailable = timeOptions.find(option => !option.disabled);
      timeSelect.value = firstAvailable ? firstAvailable.value : '';
    }

    const firstAvailable = timeOptions.find(option => !option.disabled);
    if (!firstAvailable) {
      timeSelect.value = '';
      timeSelect.disabled = true;
    }
    return firstAvailable;
  }

  function updateSummary() {
    if (!serviceSelect || !dateInput || !timeSelect || !summaryText) return;
    const svc = serviceSelect.value;
    const dt = dateInput.value || 'Fecha por definir';
    const tm = timeSelect.value || 'Horario por elegir';
    summaryText.textContent = `${svc} • ${dt} a las ${tm}`;
  }

  function updateSubmitState() {
    if (submitButton) {
      submitButton.disabled = isSubmitting || !timeSelect || timeSelect.disabled || !timeSelect.value;
    }
  }

  function setAvailabilityMessage(message, isError) {
    if (!availabilityMessage) return;
    availabilityMessage.textContent = message;
    availabilityMessage.classList.toggle('text-red-300', Boolean(isError));
    availabilityMessage.classList.toggle('text-gray-300', !isError);
  }

  async function loadAvailability() {
    if (!dateInput || !timeSelect) return;
    const requestId = ++availabilityRequest;
    const date = dateInput.value;

    if (!date) {
      timeSelect.value = '';
      timeSelect.disabled = true;
      updateSummary();
      updateSubmitState();
      setAvailabilityMessage('Selecciona una fecha para consultar los horarios.', false);
      return;
    }

    if (availabilityDate !== date) {
      availabilityDate = date;
      bookedTimes = new Set();
    }
    timeSelect.disabled = true;
    updateSubmitState();
    setAvailabilityMessage('Consultando horarios disponibles...', false);

    try {
      const response = await fetch(`/api/availability?date=${encodeURIComponent(date)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudieron consultar los horarios.');
      if (requestId !== availabilityRequest) return;

      bookedTimes = new Set(result.bookedTimes);
      const firstAvailable = updateTimeOptions();
      if (!firstAvailable) {
        timeSelect.value = '';
        timeSelect.disabled = true;
        updateSummary();
        setAvailabilityMessage('No hay horarios disponibles para esta fecha. Elige otro día.', true);
      } else {
        if (!timeSelect.value || bookedTimes.has(timeSelect.value)) {
          timeSelect.value = firstAvailable.value;
        }
        timeSelect.disabled = false;
        setAvailabilityMessage('Los horarios ocupados ya no se pueden seleccionar.', false);
      }

      updateSummary();
      updateSubmitState();
    } catch (error) {
      if (requestId !== availabilityRequest) return;
      timeOptions.forEach(option => {
        option.disabled = false;
        option.textContent = option.value;
      });
      if (!timeSelect.value || !timeOptions.some(option => option.value === timeSelect.value)) {
        timeSelect.value = timeOptions[0] ? timeOptions[0].value : '';
      }
      timeSelect.disabled = false;
      setAvailabilityMessage(
        'No se pudieron consultar las reservaciones. Puedes elegir un horario, pero para guardar la cita inicia el servidor con "python server.py".',
        true
      );
      updateTimeOptions();
      updateSummary();
      updateSubmitState();
    }
  }

  [serviceSelect, timeSelect].forEach(element => {
    if (element) element.addEventListener('change', updateSummary);
  });
  if (dateInput) {
    dateInput.addEventListener('change', () => {
      updateSummary();
      loadAvailability();
    });
  }
  window.setInterval(() => {
    if (!dateInput || !timeSelect) return;
    const today = getLocalDateString();
    dateInput.min = today;
    if (dateInput.value < today) {
      dateInput.value = today;
      loadAvailability();
      return;
    }
    updateTimeOptions();
    updateSummary();
    updateSubmitState();
  }, 30000);
  updateSummary();
  if (dateInput && dateInput.value) loadAvailability();

  // Envío de cita hacia WhatsApp
  if (bookingForm) {
    bookingForm.addEventListener('submit', async function(e) {
      e.preventDefault();
      if (!bookingForm.reportValidity() || isSubmitting) return;

      const name = document.getElementById('clientName').value.trim();
      const phone = document.getElementById('clientPhone').value.trim();
      const service = serviceSelect.value;
      const notes = document.getElementById('clientNotes').value.trim();
      const date = dateInput.value;
      const time = timeSelect.value;
      const confirmationBox = document.getElementById('bookingConfirmation');
      const confirmationDetails = document.getElementById('confirmationDetails');
      const directWaLink = document.getElementById('directWaLink');

      isSubmitting = true;
      updateSubmitState();
      bookingStatus.textContent = 'Guardando tu reservación...';

      try {
        const response = await fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, phone, service, notes, date, time })
        });
        const result = await response.json();
        if (!response.ok) {
          if (response.status === 409) await loadAvailability();
          throw new Error(result.error || 'No se pudo guardar la reservación.');
        }

        const message = [
          'Hola *BARBER DILAN*, quiero confirmar mi cita:',
          '',
          `• *Cliente:* ${name}`,
          `• *Teléfono:* ${phone}`,
          `• *Servicio:* ${service}`,
          `• *Fecha:* ${date}`,
          `• *Horario:* ${time}`,
          notes ? `• *Notas:* ${notes}` : ''
        ].filter(Boolean).join('\n');

        confirmationDetails.textContent = `${name}, tu reservación para ${service} el ${date} a las ${time} quedó guardada.`;
        directWaLink.href = `https://wa.me/523337010458?text=${encodeURIComponent(message)}`;
        confirmationBox.classList.remove('hidden');
        bookingStatus.textContent = 'Reservación guardada. Abre WhatsApp para confirmar con la barbería.';
        await loadAvailability();
      } catch (error) {
        bookingStatus.textContent = error.message || 'Ocurrió un error al guardar tu reservación.';
      }

      isSubmitting = false;
      updateSubmitState();
    });
  }
});

// Selección directa de servicio desde las tarjetas
function selectService(serviceName) {
  const select = document.getElementById('serviceSelect');
  if (select) {
    select.value = serviceName;
    select.dispatchEvent(new Event('change'));
  }
  const citasSection = document.getElementById('citas');
  if (citasSection) {
    citasSection.scrollIntoView({ behavior: 'smooth' });
  }
}

// Filtro de galería
function filterGallery(category, btn) {
  document.querySelectorAll('.gallery-filter-btn').forEach(b => {
    b.classList.remove('active');
  });
  btn.classList.add('active');

  document.querySelectorAll('.gallery-item').forEach(item => {
    if (category === 'all' || item.dataset.category === category) {
      item.classList.remove('hidden');
    } else {
      item.classList.add('hidden');
    }
  });
}

// Lightbox de galería
function openLightbox(title, desc, imageUrl) {
  document.getElementById('lbTitle').textContent = title;
  const description = document.getElementById('lbDesc');
  description.textContent = desc;
  description.classList.toggle('hidden', !desc);
  const image = document.getElementById('lbImage');
  if (image) {
    image.classList.toggle('hidden', !imageUrl);
    image.alt = imageUrl ? title : '';
    if (imageUrl) image.src = imageUrl;
    else image.removeAttribute('src');
  }
  document.getElementById('lightboxModal').classList.remove('hidden');
}

function closeLightbox() {
  document.getElementById('lightboxModal').classList.add('hidden');
}
