// سِكَّة (SIKKA) - بيانات المناطق في مصر، الكباتن، وطلبات الركاب

window.SIKKA_DATA = {
  locations: [
    { id: 'nasr_city', name: 'مدينة نصر - عباس العقاد', lat: 30.0561, lng: 31.3394 },
    { id: 'new_cairo', name: 'التجمع الخامس - شارع التسعين', lat: 30.0169, lng: 31.4342 },
    { id: 'maadi', name: 'المعادي - شارع 9', lat: 29.9602, lng: 31.2569 },
    { id: 'zamalek', name: 'الزمالك - 26 يوليو', lat: 30.0609, lng: 31.2197 },
    { id: 'mohandessin', name: 'المهندسين - ميدان لبنان', lat: 30.0511, lng: 31.1965 },
    { id: 'downtown', name: 'وسط البلد - ميدان التحرير', lat: 30.0444, lng: 31.2357 },
    { id: 'heliopolis', name: 'مصر الجديدة - الكوربة', lat: 30.0911, lng: 31.3282 },
    { id: 'dokki', name: 'الدقي - جامعة القاهرة', lat: 30.0276, lng: 31.2101 },
    { id: 'october', name: '6 أكتوبر - ميدان الحصري', lat: 29.9723, lng: 30.9435 },
    { id: 'smart_village', name: 'القرية الذكية - الشيخ زايد', lat: 30.0714, lng: 31.0167 }
  ],

  // الكباتن وأصحاب العربيات المتاحين (للراكب)
  drivers: [
    {
      id: 'drv_1',
      name: 'م. طارق المنياوي',
      avatar: 'ط',
      rating: '4.98',
      trips: 142,
      car: 'كيا سبورتاج 2025 • سوداء',
      plate: 'أ ط ر 482',
      tier: 'free', // ببلاش خالص - في طريقي
      price: 0,
      uberEstimate: 210,
      seatsTotal: 4,
      seatsAvailable: 3,
      fromId: 'nasr_city',
      toId: 'new_cairo',
      lat: 30.0532,
      lng: 31.3465,
      etaMin: 3,
      note: 'رايح شغلي في التجمع الخامس كل يوم، معايا 3 كراسي فاضية في طريقي ببلاش لوجه الله وونس في السكة.'
    },
    {
      id: 'drv_2',
      name: 'د. سيف الدين خالد',
      avatar: 'س',
      rating: '4.95',
      trips: 89,
      car: 'هيونداي توسان 2024 • فضي',
      plate: 'ق م ن 915',
      tier: 'free',
      price: 0,
      uberEstimate: 185,
      seatsTotal: 4,
      seatsAvailable: 4,
      fromId: 'heliopolis',
      toId: 'downtown',
      lat: 30.0840,
      lng: 31.3180,
      etaMin: 5,
      note: 'نازل وسط البلد دلوقتي ومعايا العربية فاضية (4 كراسي)، اللي على طريقي يركب معايا مجاناً.'
    },
    {
      id: 'drv_3',
      name: 'أحمد عبد الرحمن',
      avatar: 'أ',
      rating: '4.91',
      trips: 264,
      car: 'نيسان صني 2024 • رمادي',
      plate: 'س د ع 317',
      tier: 'budget', // مبلغ بسيط - مشاركة بنزين
      price: 50,
      uberEstimate: 200,
      seatsTotal: 4,
      seatsAvailable: 4,
      fromId: 'nasr_city',
      toId: 'new_cairo',
      lat: 30.0598,
      lng: 31.3310,
      etaMin: 2,
      note: 'مشاركة بنزين بس! رايح التجمع ومعايا 4 كراسي فاضية، الكرسي بـ 50 جنيه بدل ما تدفع 200 جنيه في أوبر.'
    },
    {
      id: 'drv_4',
      name: 'كابتن كريم الجندي',
      avatar: 'ك',
      rating: '4.88',
      trips: 310,
      car: 'إم جي ZS 2025 • أبيض',
      plate: 'ع ص ل 774',
      tier: 'budget',
      price: 45,
      uberEstimate: 190,
      seatsTotal: 4,
      seatsAvailable: 2,
      fromId: 'mohandessin',
      toId: 'new_cairo',
      lat: 30.0495,
      lng: 31.2090,
      etaMin: 4,
      note: 'متحرك على الدائري للتجمع، فاضل كرسيين في العربية بمبلغ رمزي 45 ج.م مشاركة طريق.'
    },
    {
      id: 'drv_5',
      name: 'كابتن محمود الشاذلي',
      avatar: 'م',
      rating: '4.94',
      trips: 1120,
      car: 'تويوتا كورولا 2025 • كحلي',
      plate: 'ب رق 602',
      tier: 'regular', // مشوار خاص بفلوس عادي
      price: 185,
      uberEstimate: 225,
      seatsTotal: 4,
      seatsAvailable: 4,
      fromId: 'nasr_city',
      toId: 'new_cairo',
      lat: 30.0505,
      lng: 31.3512,
      etaMin: 2,
      note: 'كابتن توصيل خاص — العربية كلها لحسابك من الباب للباب في أسرع وقت وتكييف ممتاز.'
    },
    {
      id: 'drv_6',
      name: 'كابتن وائل فؤاد',
      avatar: 'و',
      rating: '4.87',
      trips: 845,
      car: 'بي واي دي F3 • ذهبي',
      plate: 'م هـ د 128',
      tier: 'regular',
      price: 165,
      uberEstimate: 205,
      seatsTotal: 4,
      seatsAvailable: 4,
      fromId: 'maadi',
      toId: 'dokki',
      lat: 29.9695,
      lng: 31.2530,
      etaMin: 4,
      note: 'مشوار خاص مباشر بفلوس، جاهز للتحرك فوراً لأي مكان.'
    }
  ],

  // طلبات الركاب المعروضة للدرايفر (لما المستخدم يدخل كصاحب عربية / درايفر)
  passengerRequests: [
    {
      id: 'req_1',
      name: 'يوسف حازم',
      avatar: 'ي',
      rating: '4.96',
      seatsNeeded: 1,
      tierRequested: 'budget',
      offeredPrice: 50,
      uberEstimate: 200,
      fromId: 'nasr_city',
      toId: 'new_cairo',
      lat: 30.0575,
      lng: 31.3412,
      distanceAway: '600 متر منك',
      note: 'رايح الجامعة في التجمع الخامس، لو حد في طريقه ياخدني بـ 50 جنيه بدل 200 جنيه في أوبر.'
    },
    {
      id: 'req_2',
      name: 'الحاج عبد الله سالم',
      avatar: 'ع',
      rating: '5.00',
      seatsNeeded: 2,
      tierRequested: 'free',
      offeredPrice: 0,
      uberEstimate: 175,
      fromId: 'nasr_city',
      toId: 'downtown',
      lat: 30.0521,
      lng: 31.3320,
      distanceAway: '1.1 كم منك',
      note: 'رايح القصر العيني أنا وابني، لو حد ابن حلال رايح وسط البلد في طريقه ياخدنا معاه.'
    },
    {
      id: 'req_3',
      name: 'مروان و3 أصدقاء',
      avatar: 'م',
      rating: '4.89',
      seatsNeeded: 4,
      tierRequested: 'budget',
      offeredPrice: 120,
      uberEstimate: 240,
      fromId: 'mohandessin',
      toId: 'october',
      lat: 30.0518,
      lng: 31.1992,
      distanceAway: '2.3 كم منك',
      note: 'إحنا 4 صحاب محتاجين الـ 4 كراسي رايحين الحصري، هندفع 120 جنيه كلنا مع بعض لو حد في طريقه.'
    },
    {
      id: 'req_4',
      name: 'ندى الشرقاوي',
      avatar: 'ن',
      rating: '4.97',
      seatsNeeded: 1,
      tierRequested: 'regular',
      offeredPrice: 180,
      uberEstimate: 215,
      fromId: 'zamalek',
      toId: 'new_cairo',
      lat: 30.0615,
      lng: 31.2214,
      distanceAway: '1.8 كم منك',
      note: 'محتاجة عربية مشوار خاص ومستعجلة جداً للتجمع الخامس، مستعدة أدفع 180 جنيه.'
    }
  ],

  autoRepliesRiderMode: [
    'تمام يا غالي أنا شايف اللوكيشن بتاعك على الـ GPS، قدامي دقيقتين بالظبط وأكون عندك 🚗',
    'ولا يهمك الطريق سالك النهاردة إن شاء الله، العربية تكييفها شغال ومستنيك عند النقطة الخضرا.',
    'تمام وصلت قرب العلامة، هضربلك كلاكس خفيف أول ما ألمحك 👍',
    'تسلم يا حبيبي، تنورني في السكة!'
  ],

  autoRepliesDriverMode: [
    'تسلم جداً يا كابتن ربنا يباركلك! أنا واقف جاهز عند اللوكيشن بالظبط 📍',
    'تمام يا فندم مستني حضرتك، معاك دقيقتين براحتك خالص.',
    'ألف شكر ليك بجد وفرت عليا كتير، أول ما توصل قولي لون العربية.',
    'تمام أنا شايفك بتقرب على الخريطة أهو!'
  ]
};
