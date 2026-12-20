/**
 * ============================================================================
 *  CONFIGURACIÓN ÚNICA DE LA BIENVENIDA
 * ============================================================================
 *  Todo lo que es "dato del evento" vive acá. Ningún componente tiene nombres,
 *  fechas, horarios ni textos hardcodeados: si querés cambiar algo, es acá.
 *
 *  ⚠ = PLACEHOLDER / A CONFIRMAR. Buscá "⚠" para ver todo lo pendiente.
 *
 *  Algunas cosas se pueden pisar desde el panel /admin sin volver a deployar
 *  (link de Drive, preguntas del quiz, predicciones, ETA, mensajes).
 * ============================================================================
 */

import type { EventConfig } from "@/lib/config-types";

export const eventConfig: EventConfig = {
  // --------------------------------------------------------------------------
  // La homenajeada
  // --------------------------------------------------------------------------
  guestOfHonor: {
    name: "Sofi", // ⚠ EJEMPLO · como le dicen (se usa en toda la web)
    fullName: "Sofía", // ⚠ EJEMPLO · nombre completo (muro "para ella")
    // Foto: el archivo va en private/homenajeada.jpg (NO en /public): la sirve /api/foto
    // sólo a invitados aprobados. Mientras no exista, se ve el dibujo de ejemplo.
    photoUrl: "/api/foto",
    photoAlt: "Foto de la homenajeada",
  },

  // --------------------------------------------------------------------------
  // La fiesta
  // --------------------------------------------------------------------------
  event: {
    date: "2027-03-11", // ⚠ EJEMPLO · jueves 11 de marzo de 2027
    weekdayLabel: "jueves 11 de marzo",
    startTime: "19:30", // hora Argentina
    timeNote: "hora estimada", // la hora es aproximada (depende del vuelo); "" = hora fija
    endTime: "", // sin hora de fin (vacío = no se muestra ni va al calendario)
    timezone: "America/Argentina/Buenos_Aires",
    venueName: "Casa de la familia (a confirmar)", // ⚠ EJEMPLO
    address: "Calle Falsa 123, CABA (a confirmar)", // ⚠ EJEMPLO
    city: "Buenos Aires",
    notes: "Traé ganas de abrazar. Dress code: el que te haga feliz.", // ⚠ PLACEHOLDER
    mapsUrl: "https://www.google.com/maps/search/?api=1&query=Obelisco%2C%20Buenos%20Aires", // ⚠ EJEMPLO
    // ⚠ EJEMPLO · coordenadas del lugar (hoy: el Obelisco). Sacalas de Google Maps con clic derecho.
    coords: { lat: -34.6037, lon: -58.3816 },
    // Cómo se llama el destino en la cuenta regresiva ("Llega a casa en…")
    arrivalLabel: "casa",
  },

  // --------------------------------------------------------------------------
  // El "paquete"
  // --------------------------------------------------------------------------
  package: {
    originCity: "Barcelona",
    originCountry: "España",
    destinationCity: "Buenos Aires",
    // Código de seguimiento ficticio (humor). Se puede copiar desde el tracker.
    trackingCode: "AR-BCN-BUE-0311-DEMO",
    contents: "1 (una) persona muy extrañada, 18 meses de anécdotas, acento a verificar",
    // Minutos estimados entre que aterriza y sale del aeropuerto (migraciones + valijas).
    // Se usa sólo para estimar la llegada a la fiesta antes de que vos marques "salimos".
    airportExitMinutes: 75,
  },

  // --------------------------------------------------------------------------
  // Vuelos (uno o varios tramos). El paquete pasa por "En conexión" entre tramos.
  //  - flightNumber: lo que se muestra (código IATA de la aerolínea + número).
  //  - ident: lo que se le pide a la API. Para FlightAware conviene el ICAO (XYZ1234).
  //  - scheduledDeparture / scheduledArrival: ISO con zona horaria. El guard que
  //    impide gastar consultas antes de tiempo se basa en ESTOS horarios.
  // --------------------------------------------------------------------------
  legs: [
    {
      flightNumber: "XY1234", // ⚠ EJEMPLO (número ficticio)
      ident: "XYZ1234", // ⚠ EJEMPLO · código ICAO de la aerolínea + número
      airline: "Aerolínea de ejemplo",
      date: "2027-03-11", // fecha de llegada
      originIata: "BCN",
      destIata: "EZE",
      // Horarios programados (con zona horaria). Las demoras las trae la API; éstos definen cuándo empezar a consultar.
      scheduledDeparture: "2027-03-11T00:30:00+01:00", // 20:30 del miércoles en Argentina
      scheduledArrival: "2027-03-11T10:10:00-03:00",
      // Si el vuelo hace escala técnica y el proveedor sólo informa el último tramo, listala acá: stops: ["LPA"],
    },
  ],

  // Aeropuertos conocidos (agregá el de la escala si hace falta).
  airports: {
    BCN: { name: "Barcelona-El Prat", city: "Barcelona", lat: 41.2974, lon: 2.0833, tz: "Europe/Madrid" },
    LPA: { name: "Gran Canaria", city: "Las Palmas", lat: 27.9319, lon: -15.3866, tz: "Atlantic/Canary" },
    MAD: { name: "Madrid-Barajas", city: "Madrid", lat: 40.4983, lon: -3.5676, tz: "Europe/Madrid" },
    LIS: { name: "Lisboa Humberto Delgado", city: "Lisboa", lat: 38.7813, lon: -9.1359, tz: "Europe/Lisbon" },
    GRU: { name: "São Paulo-Guarulhos", city: "San Pablo", lat: -23.4356, lon: -46.4731, tz: "America/Sao_Paulo" },
    FCO: { name: "Roma Fiumicino", city: "Roma", lat: 41.8003, lon: 12.2389, tz: "Europe/Rome" },
    EZE: { name: "Ezeiza Ministro Pistarini", city: "Ezeiza", lat: -34.8222, lon: -58.5358, tz: "America/Argentina/Buenos_Aires" },
    AEP: { name: "Aeroparque Jorge Newbery", city: "Buenos Aires", lat: -34.5592, lon: -58.4156, tz: "America/Argentina/Buenos_Aires" },
  },

  // --------------------------------------------------------------------------
  // Tramo por ruta: localidades desde el aeropuerto de llegada hasta la fiesta.
  // minutesToDestination = minutos aproximados que faltan desde ahí. ⚠ EJEMPLO:
  // son ESTIMACIONES hasta el centro de Buenos Aires; ajustalas al camino real.
  // Se elige la lista según el aeropuerto de destino del último tramo aéreo.
  // --------------------------------------------------------------------------
  route: {
    EZE: [
      { name: "Aeropuerto de Ezeiza", lat: -34.8222, lon: -58.5358, minutesToDestination: 55 },
      { name: "Riccheri", lat: -34.7052, lon: -58.5051, minutesToDestination: 45 },
      { name: "General Paz", lat: -34.6385, lon: -58.5288, minutesToDestination: 35 },
      { name: "Perito Moreno", lat: -34.633, lon: -58.47, minutesToDestination: 25 },
      { name: "25 de Mayo", lat: -34.6235, lon: -58.41, minutesToDestination: 15 },
      { name: "9 de Julio", lat: -34.616, lon: -58.3815, minutesToDestination: 8 },
    ],
    AEP: [
      { name: "Aeroparque", lat: -34.5592, lon: -58.4156, minutesToDestination: 25 },
      { name: "Costanera", lat: -34.57, lon: -58.4, minutesToDestination: 20 },
      { name: "Figueroa Alcorta", lat: -34.58, lon: -58.395, minutesToDestination: 15 },
      { name: "Libertador", lat: -34.59, lon: -58.385, minutesToDestination: 10 },
      { name: "9 de Julio", lat: -34.599, lon: -58.382, minutesToDestination: 5 },
    ],
  },
  // Velocidad promedio para el cálculo en línea recta si el ruteo (OSRM) falla.
  roadAverageKmh: 85,
  // Con cuántos minutos restantes el estado pasa solo a "¡Fuera para reparto!".
  nearbyMinutes: 15,

  // --------------------------------------------------------------------------
  // Fotos
  // --------------------------------------------------------------------------
  driveFolderUrl: "", // ⚠ link a una carpeta compartida de Google Drive (o cargalo desde /admin)

  // --------------------------------------------------------------------------
  // API de vuelos y presupuesto de consultas
  // --------------------------------------------------------------------------
  api: {
    // "airlabs" (plan gratis sin tarjeta, 1.000 consultas/mes) | "aeroapi" (FlightAware,
    // pide tarjeta) | "mock" (sólo pruebas). Se puede pisar con la variable FLIGHT_PROVIDER.
    provider: "airlabs",
    // Respaldo si el principal falla (sólo se usa si tiene API key). null = sin respaldo.
    fallbackProvider: "aeroapi",
    // Posición del avión gratis vía ADS-B comunitario (no gasta cupo). Sin cobertura en medio del océano.
    positionProvider: "adsblol",
    dailyCap: 800, // consultas máximas por día (hora Argentina)
    monthlyCap: 900, // techo duro mensual (AirLabs gratis: 1.000/mes · AeroAPI: US$5 ≈ 1.000)
    providerTestDailyCap: 10, // tope de la herramienta "probar proveedor" del admin
    intervals: {
      inFlightSec: 120, // cada ~2 min en el aire
      groundSec: 300, // cada ~5 min en tierra antes de despegar
      connectionSec: 300, // en la escala
    },
    windowBeforeMin: 180, // empieza a consultar 3 h antes de la salida programada
    windowAfterMin: 120, // hasta 2 h después del aterrizaje estimado del último tramo
    afterLandedMarginMin: 20, // ...o 20 min después de que aterrizó, lo que pase primero
    maxWindowExtensionMin: 720, // si el vuelo se demora mucho, nunca extender la ventana más de 12 h
    requestTimeoutMs: 8000,
    // Si no hay datos de la API, estimar estados con el horario programado (marcado "estimado").
    scheduleFallback: true,
    // Cuánto dura el estado "¡Despegó!" antes de pasar a "En tránsito".
    departedStateMinutes: 20,
  },

  // --------------------------------------------------------------------------
  // Quiz "¿Cuánto cambió en 1,5 años?" ⚠ PREGUNTAS DE EJEMPLO: reemplazalas
  // (también se pueden editar desde /admin → Actividades).
  // --------------------------------------------------------------------------
  quiz: {
    enabled: false, // apagado por defecto. true = aparece en el hub, con ranking y todo.
    title: "¿Cuánto cambió en 1,5 años?",
    secondsPerQuestion: 20,
    questions: [
      {
        q: "¿Cuántas veces por hora dice «vale» ahora?",
        options: ["Nunca, porteña de ley", "Una o dos", "Cada tres palabras", "Ya dice «tío» también"],
        correct: 2,
      },
      {
        q: "¿Qué fue lo que más extrañó de casa?",
        options: ["La familia", "Los mates con amigos", "Los sánguches de miga", "El barrio"],
        correct: 1,
      },
      {
        q: "¿A qué hora cena ahora?",
        options: ["21 h, como siempre", "22:30, a la española", "Merienda-cena a las 19", "Medianoche, argentina total"],
        correct: 1,
      },
      {
        q: "¿Cuántos países visitó en este año y medio?",
        options: ["0 a 2", "3 a 5", "6 a 9", "10 o más"],
        correct: 1,
      },
      {
        q: "¿Qué va a pedir primero cuando llegue?",
        options: ["Un asado", "Un alfajor", "Facturas", "Un fernet"],
        correct: 0,
      },
    ],
  },

  // --------------------------------------------------------------------------
  // Predicciones ⚠ DE EJEMPLO (se pueden agregar/editar/resolver desde /admin)
  // --------------------------------------------------------------------------
  predictions: [
    {
      id: "llora",
      question: "¿Llora o no llora cuando nos ve?",
      options: [
        { id: "si", label: "Para mí sí" },
        { id: "no", label: "Para mí no" },
      ],
      points: 100,
    },
    {
      id: "hora",
      question: "¿A qué hora llega a casa?",
      options: [
        { id: "antes", label: "Antes de las 14:30" },
        { id: "puntual", label: "14:30 a 15:30" },
        { id: "media", label: "15:30 a 16:30" },
        { id: "mucho", label: "Después de las 16:30" },
      ],
      points: 150,
    },
    {
      id: "extranaba",
      question: "¿Cuántas veces dice «che, qué extrañaba esto»?",
      options: [
        { id: "0-2", label: "0 a 2" },
        { id: "3-5", label: "3 a 5" },
        { id: "6+", label: "6 o más" },
      ],
      points: 100,
    },
    {
      id: "acento",
      question: "¿Vuelve con acento español?",
      options: [
        { id: "si", label: "Para mí sí" },
        { id: "no", label: "Para mí no" },
      ],
      points: 100,
    },
  ],

  // --------------------------------------------------------------------------
  // Muro de mensajes
  // --------------------------------------------------------------------------
  wall: {
    hiddenUntilReveal: true, // los mensajes se ven recién cuando toques "Revelar" en el admin
    showCountWhileHidden: true,
    maxLength: 500,
    allowPhoto: true, // foto chiquita (se achica en el celular antes de subirla)
  },

  // --------------------------------------------------------------------------
  // Bingo gallego: cada invitado recibe un cartón al azar con palabras que la
  // homenajeada seguro trae de España. Se marca cuando se la escuchan decir.
  // La mezcla de cada cartón la define `quota` (expresiones / palabras "cambiadas" / catalanismos).
  // --------------------------------------------------------------------------
  bingo: {
    title: "Bingo gallego",
    subtitle: "Marcá cada palabra cuando se la escuches decir a {name}",
    // 6 palabras por cartón (2 filas × 3): línea = una fila de 3, ¡bingo! = las 6.
    rows: 2,
    cols: 3,
    quota: { expr: 3, vocab: 2, cat: 1 },
    points: { line: 500, full: 1500 },
    words: [
      // Expresiones de España
      { id: "vale", word: "Vale", meaning: "dale / ok", kind: "expr" },
      { id: "tio", word: "Tío / Tía", meaning: "che, amigo/a", kind: "expr" },
      { id: "guay", word: "Guay", meaning: "copado", kind: "expr" },
      { id: "mola", word: "Mola", meaning: "me copa", kind: "expr" },
      { id: "flipar", word: "Flipar", meaning: "flashear", kind: "expr" },
      { id: "venga", word: "Venga", meaning: "dale, vamos", kind: "expr" },
      { id: "enplan", word: "En plan", meaning: "tipo, onda", kind: "expr" },
      { id: "sabes", word: "¿Sabes?", meaning: "¿viste?", kind: "expr" },
      { id: "quefuerte", word: "¡Qué fuerte!", meaning: "¡no te puedo creer!", kind: "expr" },
      { id: "atope", word: "A tope", meaning: "a full", kind: "expr" },
      { id: "hostia", word: "¡Hostia!", meaning: "¡uh, la pucha!", kind: "expr" },
      { id: "jolin", word: "¡Jo! / ¡Jolín!", meaning: "¡uh, qué macana!", kind: "expr" },
      { id: "tela", word: "Tela", meaning: "tremendo", kind: "expr" },
      { id: "morro", word: "Qué morro", meaning: "qué caradura", kind: "expr" },
      { id: "currar", word: "Currar", meaning: "laburar", kind: "expr" },
      { id: "pasta", word: "Pasta", meaning: "guita", kind: "expr" },
      { id: "mogollon", word: "Mogollón", meaning: "un montón", kind: "expr" },
      { id: "majo", word: "Majo / Maja", meaning: "buena onda", kind: "expr" },
      { id: "cutre", word: "Cutre", meaning: "berreta", kind: "expr" },
      { id: "chungo", word: "Chungo", meaning: "feo, complicado", kind: "expr" },
      { id: "guiri", word: "Guiri", meaning: "turista", kind: "expr" },
      { id: "quedar", word: "Quedar", meaning: "juntarse", kind: "expr" },
      { id: "canas", word: "De cañas", meaning: "a tomar unas birras", kind: "expr" },
      { id: "bocata", word: "Bocata", meaning: "sánguche", kind: "expr" },
      { id: "cotilla", word: "Cotilla", meaning: "chusma", kind: "expr" },
      { id: "liarla", word: "Liarla", meaning: "mandarse una macana", kind: "expr" },
      { id: "yaves", word: "Ya ves", meaning: "y bueno, viste", kind: "expr" },
      { id: "hombre", word: "¡Hombre!", meaning: "¡pero obvio!", kind: "expr" },
      // Palabras que allá se dicen distinto
      { id: "coger", word: "Coger", meaning: "agarrar (¡allá es inocente!)", kind: "vocab" },
      { id: "movil", word: "Móvil", meaning: "celular", kind: "vocab" },
      { id: "ordenador", word: "Ordenador", meaning: "compu", kind: "vocab" },
      { id: "zumo", word: "Zumo", meaning: "jugo", kind: "vocab" },
      { id: "coche", word: "Coche", meaning: "auto", kind: "vocab" },
      { id: "piso", word: "Piso", meaning: "depto", kind: "vocab" },
      { id: "patata", word: "Patata", meaning: "papa", kind: "vocab" },
      { id: "vosotros", word: "Vosotros", meaning: "ustedes", kind: "vocab" },
      { id: "conducir", word: "Conducir", meaning: "manejar", kind: "vocab" },
      { id: "metro", word: "El metro", meaning: "el subte", kind: "vocab" },
      { id: "nevera", word: "Nevera", meaning: "heladera", kind: "vocab" },
      { id: "chaqueta", word: "Chaqueta", meaning: "campera", kind: "vocab" },
      // Catalanismos de Barcelona
      { id: "nen", word: "Nen / Nena", meaning: "nene/a, che", kind: "cat" },
      { id: "apa", word: "Apa", meaning: "bueno, dale, chau", kind: "cat" },
      { id: "ostres", word: "¡Ostras! / ¡Ostres!", meaning: "¡uy!", kind: "cat" },
      { id: "bondia", word: "Bon dia", meaning: "buen día", kind: "cat" },
      { id: "adeu", word: "Adéu", meaning: "chau", kind: "cat" },
      { id: "merci", word: "Merci", meaning: "gracias", kind: "cat" },
      { id: "nano", word: "Nano / Nana", meaning: "pibe / piba", kind: "cat" },
      { id: "escolta", word: "Escolta", meaning: "escuchá", kind: "cat" },
    ],
  },

  // --------------------------------------------------------------------------
  // Textos. {name} = homenajeada, {city} = ciudad, {locality} = localidad,
  // {minutes} = minutos restantes, {origin} = ciudad de origen.
  // --------------------------------------------------------------------------
  texts: {
    siteTitle: "La bienvenida de {name}",
    surpriseTitle: "Tenés una invitación ✉️",
    surpriseDescription: "Te llegó un sobre. Abrilo para ver de qué se trata.",
    appName: "La Bienvenida",
    appShortName: "Bienvenida",
    inviteHeadline: "¡Estás invitado/a a la bienvenida de {name}!",
    inviteSubline: "Después de un año y medio en {origin}, el paquete vuelve a casa. Y lo vamos a recibir como se merece.",
    states: {
      AT_ORIGIN: { title: "En {origin}", detail: "El paquete está en {origin}, preparándose para el despacho." },
      AT_AIRPORT: { title: "En el aeropuerto", detail: "El paquete llegó al aeropuerto y está en control de despacho." },
      DEPARTED: { title: "¡Despachado!", detail: "¡El paquete salió! Rumbo a Argentina." },
      IN_FLIGHT: { title: "En tránsito", detail: "En tránsito sobre el Atlántico." },
      CONNECTION: { title: "En conexión", detail: "En centro de distribución en {city}." },
      LANDED: { title: "Aterrizó", detail: "¡Aterrizó en Argentina! Pasando por aduana, buscando el sello." },
      LEFT_AIRPORT: { title: "Salió del aeropuerto", detail: "El paquete salió del aeropuerto, en camino a {destination}." },
      ON_ROAD: { title: "En ruta", detail: "Pasando por {locality}. Llega en ~{minutes} min." },
      NEARBY: { title: "Fuera para reparto", detail: "¡Fuera para reparto! Preparen los abrazos." },
      ARRIVED: { title: "¡Entregado!", detail: "¡ENTREGADO! El paquete llegó a destino." },
    },
    flightIssue: {
      cancelled: "Hubo un cambio en el vuelo. El paquete fue reprogramado: actualizamos en breve.",
      diverted: "El vuelo tuvo un desvío. Lo seguimos de cerca.",
      delayed: "El paquete viene con un poquito de demora. Paciencia, que llega.",
    },
    hype: {
      daysLeft: "¡Faltan {days} días para que el paquete despegue!",
      tomorrow: "¡Mañana el paquete ya está en viaje!",
      atAirport: "¡El paquete ya está en el aeropuerto! Esto empieza.",
      departed: "¡Ya despegó! 🛫 No hay vuelta atrás.",
      halfway: "¡Mitad del Atlántico! Ya falta menos que lo que pasó.",
      twoHours: "¡Faltan 2 horas para que aterrice!",
      landed: "¡Tocó suelo argentino! 🇦🇷",
      onRoad: "Ruta, mate y ansiedad. Ya viene.",
      nearby: "¡Preparen los abrazos! 🫂",
      arrived: "¡Llegó! Misión cumplida. 🎉",
    },
  },

  // --------------------------------------------------------------------------
  // Tema visual (los colores también están en globals.css como variables)
  // --------------------------------------------------------------------------
  theme: {
    paper: "#F4EADB",
    ink: "#1C2742",
    celeste: "#6CACE4",
    sol: "#F5B321",
    sello: "#D2452F",
  },

  // Modo sorpresa: si está activo, los previews de links (WhatsApp, etc.) no
  // muestran el nombre ni datos que la delaten. La web nunca se indexa.
  surpriseMode: true,
};
