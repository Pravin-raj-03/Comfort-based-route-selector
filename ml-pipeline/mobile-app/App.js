import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ScrollView, StatusBar, Dimensions, TextInput, Platform, Keyboard, Alert, ActivityIndicator } from 'react-native';
import { Accelerometer, Gyroscope } from 'expo-sensors';
import * as Location from 'expo-location';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import axios from 'axios';
import * as Speech from 'expo-speech';
import { Search, Navigation, MapPin, Gauge, Info, Settings, Wind, MoveUpLeft, MoveUpRight, MoveUp, ArrowUpRight, ArrowUpLeft, X, AlertTriangle, PlusCircle, Hammer, Activity, Car, Bike, Footprints, Camera, Layers, Map as MapIcon } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';


const { width, height } = Dimensions.get('window');
const SAMPLING_INTERVAL_MS = 200; // 5 Hz
const WINDOW_SIZE = 20;

export default function App() {
  // --- Core State ---
  const [comfortScore, setComfortScore] = useState(null);
  const [location, setLocation] = useState(null);
  const [backendUrl, setBackendUrl] = useState('https://nonepical-runny-cruz.ngrok-free.dev');
  const [bufferCount, setBufferCount] = useState(0);
  const [liveData, setLiveData] = useState({ ax: 0, ay: 0, az: 0, gx: 0, gy: 0, gz: 0 });

  // --- UI/Navigation State ---
  const [searchText, setSearchText] = useState('');
  const [destination, setDestination] = useState(null);
  const [routeData, setRouteData] = useState(null);
  const [isRouting, setIsRouting] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const [followUser, setFollowUser] = useState(false); // Map browsing by default

  // --- Production/Settings State ---
  const [showSettings, setShowSettings] = useState(false);
  const [isVoiceEnabled, setIsVoiceEnabled] = useState(true);
  const [isHealthChecking, setIsHealthChecking] = useState(false);
  const [appError, setAppError] = useState(null);
  const [vehicleType, setVehicleType] = useState('car'); // 'car', 'bike', 'walking'

  // --- Navigation Mode State ---
  const [isNavigating, setIsNavigating] = useState(false);
  const [currentInstruction, setCurrentInstruction] = useState(null);
  const [nextStepIndex, setNextStepIndex] = useState(0);
  const [distanceToNext, setDistanceToNext] = useState(0);
  const [reportImage, setReportImage] = useState(null);
  const [isSegmentMode, setIsSegmentMode] = useState(false);
  const [reportEndLocation, setReportEndLocation] = useState(null);
  const [isSelectingLocation, setIsSelectingLocation] = useState(false);
  const [showTutorial, setShowTutorial] = useState(true);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [nearbyFragments, setNearbyFragments] = useState([]);
  const [selectedFragment, setSelectedFragment] = useState(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapPoints, setHeatmapPoints] = useState([]);


  // --- Refs ---
  const sensorBuffer = useRef([]);
  const currentAccel = useRef({ x: 0, y: 0, z: 0 });
  const currentGyro = useRef({ x: 0, y: 0, z: 0 });
  const mapRef = useRef(null);
  const subscriptions = useRef([]);
  const timerRef = useRef(null);
  const searchTimeout = useRef(null);

  // --- Automation Lifecycle ---
  useEffect(() => {
    // Automate everything on startup
    initializeAndStart();
    return () => cleanupSubscriptions();
  }, []);

  const initializeAndStart = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      console.warn('Location permission denied');
      return;
    }

    // Start background tracking automatically
    startBackgroundTracking();
  };

  const startBackgroundTracking = async () => {
    try {
      // 1. Start Sensors
      Accelerometer.setUpdateInterval(SAMPLING_INTERVAL_MS);
      Gyroscope.setUpdateInterval(SAMPLING_INTERVAL_MS);

      subscriptions.current.push(Accelerometer.addListener(data => { currentAccel.current = data; }));
      subscriptions.current.push(Gyroscope.addListener(data => { currentGyro.current = data; }));

      // 2. Start Sampling Timer
      timerRef.current = setInterval(sampleSensors, SAMPLING_INTERVAL_MS);

      // 3. Start Continuous Location Monitoring
      const locSub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 2, timeInterval: 500 },
        (loc) => {
          setLocation(loc);

          // Auto-panning logic
          if (mapRef.current && followUser) {
            if (isNavigating) {
              // Navigation View: "Track Up" (requires heading)
              mapRef.current.animateCamera({
                center: {
                  latitude: loc.coords.latitude,
                  longitude: loc.coords.longitude,
                },
                pitch: 45,
                heading: loc.coords.heading || 0,
                altitude: 100,
                zoom: 18
              }, { duration: 600 });

              // Process Navigation Steps
              processNavigation(loc);
            } else {
              // Normal View: Only follow if followUser is true (explicitly set via Recenter)
              mapRef.current.animateToRegion({
                latitude: loc.coords.latitude,
                longitude: loc.coords.longitude,
                latitudeDelta: 0.005,
                longitudeDelta: 0.005,
              }, 1000);
            }
          }
        }
      );
      subscriptions.current.push({ remove: locSub.remove });
    } catch (err) {
      console.error('Tracking Init Failed:', err);
    }
  };

  const cleanupSubscriptions = () => {
    subscriptions.current.forEach(s => s?.remove());
    subscriptions.current = [];
    if (timerRef.current) clearInterval(timerRef.current);
  };

  // --- Sensor Logic ---
  const sampleSensors = () => {
    const ax = currentAccel.current.x;
    const ay = currentAccel.current.y;
    const az = currentAccel.current.z;
    const gx = currentGyro.current.x;
    const gy = currentGyro.current.y;
    const gz = currentGyro.current.z;

    setLiveData({ ax, ay, az, gx, gy, gz });

    sensorBuffer.current.push([ax, ay, az, gx, gy, gz]);
    setBufferCount(sensorBuffer.current.length);

    if (sensorBuffer.current.length >= WINDOW_SIZE) {
      const window = [...sensorBuffer.current];
      sensorBuffer.current = [];
      setBufferCount(0);
      sendWindow(window);
    }
  };

  const sendWindow = async (windowData) => {
    if (!location) return;

    const payload = {
      trip_id: "consumer_user_auto",
      windows: [{
        data: windowData,
        timestamp: Date.now() / 1000,
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        speed: location.coords.speed || 0,
        heading: location.coords.heading || 0
      }]
    };

    try {
      const response = await axios.post(`${backendUrl}/api/v1/ingest`, payload, {
        timeout: 3000,
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });
      if (response.status === 200) {
        const incoming = response.data.results[0].comfort_score;
        setComfortScore(prev => prev === null ? incoming : (prev * 0.7 + incoming * 0.3));
      }
    } catch (error) {
      // Background fail silent
    }
  };

  // --- Search Suggestion Logic ---
  const fetchSuggestions = async (text) => {
    setSearchText(text);
    if (text.length < 3) {
      setSuggestions([]);
      return;
    }

    if (searchTimeout.current) clearTimeout(searchTimeout.current);

    searchTimeout.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const response = await axios.get(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(text)}&addressdetails=1&limit=5&countrycodes=in`,
          { headers: { 'User-Agent': 'RoadComfortNavigator/1.0' } }
        );
        setSuggestions(response.data);
      } catch (error) {
        console.error("Suggestion fetch failed:", error);
      } finally {
        setIsSearching(false);
      }
    }, 500); // 500ms debounce
  };

  const handleSelectSuggestion = (item) => {
    const coords = {
      latitude: parseFloat(item.lat),
      longitude: parseFloat(item.lon)
    };

    setSearchText(item.display_name);
    setSuggestions([]);
    setDestination(coords);
    setRouteData(null);
    setShowDetails(true);
    Keyboard.dismiss();

    if (mapRef.current) {
      mapRef.current.animateToRegion({
        ...coords,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      }, 1000);
    }
    findBestRoute(coords);
  };

  // --- Voice & Nav Logic ---
  const processNavigation = (loc) => {
    if (!routeData || !routeData.legs || routeData.legs.length === 0) return;

    const steps = routeData.legs[0].steps;
    if (nextStepIndex >= steps.length) {
      if (isNavigating) {
        Speech.speak("You have arrived at your destination.");
        stopNavigationMode();
      }
      return;
    }

    const nextStep = steps[nextStepIndex];
    const dist = calculateDistance(
      loc.coords.latitude, loc.coords.longitude,
      nextStep.maneuver.location[1], nextStep.maneuver.location[0]
    );

    setDistanceToNext(dist);
    setCurrentInstruction(nextStep.maneuver.instruction || nextStep.name || "Follow the route");

    // Trigger voice guidance (approx 50m before maneuver)
    if (dist < 50 && !nextStep.notified) {
      const msg = dist < 20 ? "Now, " + nextStep.maneuver.instruction : "In 50 meters, " + nextStep.maneuver.instruction;
      Speech.speak(msg);
      nextStep.notified = true; // Mark as spoken in the local routeData object
    }

    // Advance to next step if very close (< 15m)
    if (dist < 15) {
      setNextStepIndex(prev => prev + 1);
    }
  };

  const calculateDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371e3; // metres
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) *
      Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  const startNavigationMode = () => {
    if (!routeData) {
      Alert.alert("Navigation Error", "No route data found. Please wait for the route to calculate.");
      return;
    }
    if (!routeData.legs || routeData.legs.length === 0) {
      Alert.alert("Navigation Error", "Route details (legs) are missing from the response.");
      return;
    }
    if (!routeData.legs[0].steps || routeData.legs[0].steps.length === 0) {
      Alert.alert("Navigation Error", "Turn-by-turn steps are not available for this route.");
      return;
    }

    setIsNavigating(true);
    setNextStepIndex(0);

    // Zoom in and follow immediately
    if (mapRef.current && location) {
      mapRef.current.animateCamera({
        center: {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        },
        pitch: 45,
        heading: location.coords.heading || 0,
        altitude: 100,
        zoom: 18
      }, { duration: 1500 });
    }

    const firstStep = routeData.legs[0].steps[0];
    setCurrentInstruction(firstStep?.maneuver?.instruction || "Follow the route");

    // Initial voice greeting
    Speech.speak("Navigation started. High comfort route selected. " + (firstStep?.maneuver?.instruction || ""));
  };

  const stopNavigationMode = () => {
    setIsNavigating(false);
    setCurrentInstruction(null);
    Speech.stop();
  };

  // --- Navigation Logic ---
  const handleSearch = async () => {
    if (!searchText) return;
    Keyboard.dismiss();

    setIsRouting(true);
    try {
      let coords = null;

      try {
        const results = await Location.geocodeAsync(searchText);
        if (results && results.length > 0) {
          coords = { latitude: results[0].latitude, longitude: results[0].longitude };
        }
      } catch (e) {
        console.warn("Native Geocode failed, trying fallback...", e);
      }

      // Fallback to Nominatim (OpenStreetMap) if native failed or returned nothing
      if (!coords) {
        try {
          const response = await axios.get(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchText)}`, {
            headers: { 'User-Agent': 'RoadComfortNavigator/1.0' }
          });
          if (response.data && response.data.length > 0) {
            coords = {
              latitude: parseFloat(response.data[0].lat),
              longitude: parseFloat(response.data[0].lon)
            };
          }
        } catch (fbErr) {
          console.error("Fallback Geocode failed:", fbErr);
        }
      }

      if (coords) {
        setDestination(coords);
        setRouteData(null);
        setShowDetails(true);

        if (mapRef.current) {
          mapRef.current.animateToRegion({
            ...coords,
            latitudeDelta: 0.01,
            longitudeDelta: 0.01,
          }, 1000);
        }
        await findBestRoute(coords);
      } else {
        Alert.alert("Location Not Found", "Could not find that location. Please try another search.");
      }
    } catch (error) {
      console.error("Search Error:", error);
      Alert.alert("Search Error", "Search failed. Please try again.");
    } finally {
      setIsRouting(false);
    }
  };

  const setTargetDestination = (e) => {
    const coords = e.nativeEvent.coordinate;
    setDestination(coords);
    setRouteData(null);
    setShowDetails(true);
    // Trigger route automatically
    findBestRoute(coords);
  };

  const findBestRoute = async (destCoords) => {
    if (!location || !destCoords) return;

    setIsRouting(true);
    try {
      const resp = await axios.post(`${backendUrl}/api/v1/route`, {
        start_lat: location.coords.latitude,
        start_lon: location.coords.longitude,
        end_lat: destCoords.latitude,
        end_lon: destCoords.longitude,
        vehicle_type: vehicleType
      }, {
        timeout: 30000,
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });

      if (resp.data.best_comfort_route) {
        const best = resp.data.best_comfort_route;

        let coords = [];
        if (best.geometry && best.geometry.coordinates) {
          coords = best.geometry.coordinates.map(p => ({
            longitude: p[0],
            latitude: p[1]
          }));
        }

        // Ensure steps exist for navigation
        if (best.legs && best.legs.length > 0 && best.legs[0].steps) {
          best.legs[0].steps = best.legs[0].steps.map(s => ({ ...s, notified: false }));
        }

        setRouteData({ ...best, points: coords });

        if (coords.length > 0) {
          // Zoom to fit route
          mapRef.current.fitToCoordinates(coords, {
            edgePadding: { top: 100, right: 50, bottom: 300, left: 50 },
            animated: true,
          });
        }
      }
    } catch (error) {
      console.error("Routing Error:", error);
      Alert.alert("Routing Error", "Could not calculate the comfort route.");
    } finally {
      setIsRouting(false);
    }
  };

  const clearRoute = () => {
    setDestination(null);
    setRouteData(null);
    setSearchText('');
    setShowDetails(false);
  };

  const pickImage = async () => {
    let result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.5,
      base64: true,
    });

    if (!result.canceled) {
      setReportImage(`data:image/jpeg;base64,${result.assets[0].base64}`);
    }
  };

  const handleReportIssue = async (type) => {
    if (!location) return;
    setIsReporting(true);
    try {
      const payload = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        issue_type: type,
        timestamp: Date.now() / 1000,
        description: `User reported ${type}`,
        image_data: reportImage,
      };

      if (selectedFragment) {
        payload.way_id = selectedFragment.way_id || selectedFragment.id.split(':')[0];
        payload.fragment_id = selectedFragment.id;
      } else if (isSegmentMode && reportEndLocation) {
        payload.end_lat = reportEndLocation.latitude;
        payload.end_lon = reportEndLocation.longitude;
      }

      await axios.post(`${backendUrl}/api/v1/report`, payload, {
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });

      Alert.alert('Thank You!', `Your report for ${type} has been added to the crowdsourced database.`);
      setShowReportModal(false);
      setReportImage(null);
      setReportEndLocation(null);
      setSelectedFragment(null);
      setIsSegmentMode(false);
      setNearbyFragments([]);
    } catch (err) {
      Alert.alert('Report Failed', 'Could not send report to server.');
    } finally {
      setIsReporting(false);
    }
  };

  const fetchNearbyFragments = async () => {
    try {
      const response = await axios.get(`${backendUrl}/api/v1/fragments/nearby`, {
        params: {
          lat: location.coords.latitude,
          lon: location.coords.longitude,
          radius_m: 500
        },
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });
      setNearbyFragments(response.data.fragments);
    } catch (err) {
      console.error("Failed to fetch nearby fragments:", err);
    }
  };

  const openReportModal = () => {
    setShowReportModal(true);
    fetchNearbyFragments();
  };

  const fetchHeatmapData = async () => {
    try {
      const resp = await axios.get(`${backendUrl}/api/v1/analytics/heatmap`, {
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });
      setHeatmapPoints(resp.data.points);
    } catch (err) {
      console.error("Heatmap fetch failed:", err);
    }
  };

  useEffect(() => {
    if (showHeatmap) {
      fetchHeatmapData();
    } else {
      setHeatmapPoints([]);
    }
  }, [showHeatmap]);

  const handleMapPress = (e) => {
    if (isSelectingLocation) {
      const coords = e.nativeEvent.coordinate;
      setReportEndLocation(coords);
      setIsSelectingLocation(false);
      Alert.alert("Location Selected", "End of segment marked.");
    }
  };


  const checkBackendHealth = async () => {
    setIsHealthChecking(true);
    try {
      const resp = await axios.get(`${backendUrl}/health`, {
        timeout: 5000,
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });
      if (resp.data.status === 'online') {
        Alert.alert('Connection Success', `Backend is online! (Segments: ${resp.data.db_status.comfort_segments})`);
      }
    } catch (err) {
      Alert.alert('Connection Failed', 'Could not reach backend. Verify your URL.');
    } finally {
      setIsHealthChecking(false);
    }
  };

  return (
    <SafeAreaProvider>
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" />

        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={styles.map}
          mapType="standard"
          onLongPress={setTargetDestination}
          onPress={handleMapPress}

          onPanDrag={() => {
            if (followUser) setFollowUser(false);
          }}
          initialRegion={{
            latitude: 12.9745,
            longitude: 77.6111,
            latitudeDelta: 0.1,
            longitudeDelta: 0.1,
          }}
          onError={(e) => setAppError("Map failed to load. Check GPS/Data.")}
        >
          {location && (
            <Marker
              coordinate={{
                latitude: location.coords.latitude,
                longitude: location.coords.longitude,
              }}
              anchor={{ x: 0.5, y: 0.5 }}
              flat
            >
              {isNavigating ? (
                <View style={[styles.userMarker, { transform: [{ rotate: `${(location.coords.heading || 0)}deg` }] }]}>
                  <View style={styles.userMarkerArrowShadow} />
                  <Navigation size={32} color="#4f46e5" fill="#4f46e5" />
                </View>
              ) : (
                <View style={styles.userMarkerPulseContainer}>
                  <View style={styles.userMarkerPulse} />
                  <View style={styles.userMarkerInner} />
                </View>
              )}
            </Marker>
          )}

          {destination && (
            <Marker coordinate={destination}>
              <View style={styles.destMarker}>
                <MapPin size={32} color="#f43f5e" fill="#fff" strokeWidth={2.5} />
              </View>
            </Marker>
          )}

          {routeData && (
            <>
              {/* Route Casing (Shadow/Border) */}
              <Polyline
                coordinates={routeData.points}
                strokeWidth={10}
                strokeColor="rgba(0,0,0,0.15)"
                lineCap="round"
                lineJoin="round"
              />
              {/* Main Route Line */}
              <Polyline
                coordinates={routeData.points}
                strokeWidth={6}
                strokeColor={routeData.comfort_score > 0.8 ? '#10b981' : (routeData.comfort_score > 0.5 ? '#f59e0b' : '#ef4444')}
                lineCap="round"
                lineJoin="round"
              />
            </>
          )}

          {showReportModal && nearbyFragments.map((frag, idx) => (
            <React.Fragment key={frag.id}>
              <Marker
                coordinate={{ latitude: frag.lat, longitude: frag.lon }}
                onPress={() => setSelectedFragment(frag)}
              >
                <View style={[
                  styles.fragmentMarker,
                  selectedFragment?.id === frag.id && styles.fragmentMarkerSelected
                ]}>
                  <View style={[
                    styles.fragmentMarkerInner,
                    { backgroundColor: frag.comfort_score > 0.8 ? '#10b981' : (frag.comfort_score > 0.5 ? '#f59e0b' : '#ef4444') }
                  ]} />
                </View>
              </Marker>
            </React.Fragment>
          ))}

          {showHeatmap && heatmapPoints.map((point, idx) => (
            <React.Fragment key={`heat-${idx}`}>
              <Marker
                coordinate={{ latitude: point.lat, longitude: point.lon }}
                anchor={{ x: 0.5, y: 0.5 }}
              >
                <View style={[
                  styles.heatmapPoint,
                  {
                    backgroundColor: point.type === 'report' ? 'rgba(239, 68, 68, 0.4)' : 'rgba(245, 158, 11, 0.3)',
                    width: point.type === 'report' ? 40 : 30,
                    height: point.type === 'report' ? 40 : 30,
                    borderRadius: point.type === 'report' ? 20 : 15,
                  }
                ]} />
              </Marker>
            </React.Fragment>
          ))}
        </MapView>

        {/* --- UI Overlays --- */}
        <SafeAreaView style={styles.contentOverlay} pointerEvents="box-none">
          {/* Recenter Button */}
          {!followUser && location && (
            <TouchableOpacity
              style={styles.recenterBtn}
              onPress={() => {
                setFollowUser(true);
                mapRef.current?.animateToRegion({
                  latitude: location.coords.latitude,
                  longitude: location.coords.longitude,
                  latitudeDelta: 0.005,
                  longitudeDelta: 0.005,
                }, 1000);
              }}
            >
              <Navigation size={18} color="#4f46e5" fill="#4f46e5" />
              <Text style={styles.recenterText}>Recenter</Text>
            </TouchableOpacity>
          )}

          {/* Navigation Mode Header */}
          {isNavigating && currentInstruction && (
            <View style={styles.navHeader}>
              <View style={styles.navIconBox}>
                <MoveUp size={32} color="#fff" />
              </View>
              <View style={styles.navTextBox}>
                <Text style={styles.navInstructText}>{currentInstruction}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                  <Text style={styles.navDistText}>
                    {distanceToNext > 1000 ? `${(distanceToNext / 1000).toFixed(1)} km` : `${distanceToNext.toFixed(0)} m`}
                  </Text>
                  <View style={styles.navComfortPill}>
                    <Gauge size={12} color="#10b981" />
                    <Text style={styles.navComfortText}>
                      {comfortScore !== null ? `${(comfortScore * 100).toFixed(0)}% Comfort` : 'Scanning...'}
                    </Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity onPress={stopNavigationMode} style={styles.navCloseBtn}>
                <X size={24} color="#fff" />
              </TouchableOpacity>
            </View>
          )}

          {/* Floating Speedometer (Nav Mode) */}
          {isNavigating && (
            <View style={styles.floatingSpeedometer}>
              <Text style={styles.floatingSpeedVal}>
                {location ? ((location.coords.speed || 0) * 3.6).toFixed(0) : '0'}
              </Text>
              <Text style={styles.floatingSpeedUnit}>km/h</Text>
            </View>
          )}

          {/* Tutorial Overlay */}
          {showTutorial && (
            <View style={styles.tutorialOverlay}>
              <View style={styles.tutorialCard}>
                <View style={styles.tutorialHeader}>
                  <Text style={styles.tutorialTitle}>
                    {tutorialStep === 0 ? "Welcome! 🚀" :
                      tutorialStep === 1 ? "Report Fast! 🛠️" : "Pinpoint it! 📍"}
                  </Text>
                  <TouchableOpacity onPress={() => setShowTutorial(false)} style={styles.skipBtn}>
                    <Text style={styles.skipBtnText}>Skip</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.tutorialBody}>
                  {tutorialStep === 0 ? "Help your community by reporting bad road conditions. Your data helps everyone find smoother paths!" :
                    tutorialStep === 1 ? "Just click 'Report Bad Road' and select a category. It's that simple!" :
                      "PRO TIP: When in report mode, you can tap specific road fragments on the map for high-precision reporting!"}
                </Text>

                <View style={styles.tutorialFooter}>
                  <View style={styles.stepIndicator}>
                    {[0, 1, 2].map(s => (
                      <View key={s} style={[styles.stepDot, s === tutorialStep && styles.stepDotActive]} />
                    ))}
                  </View>
                  <TouchableOpacity
                    style={styles.nextBtn}
                    onPress={() => {
                      if (tutorialStep < 2) setTutorialStep(tutorialStep + 1);
                      else setShowTutorial(false);
                    }}
                  >
                    <Text style={styles.nextBtnText}>
                      {tutorialStep === 2 ? "Got it!" : "Next"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* Top Search Bar */}
          {!isNavigating && (
            <View style={styles.searchContainer}>
              <View style={styles.searchBar}>
                <TouchableOpacity onPress={handleSearch}>
                  <Search size={20} color="#64748b" style={styles.searchIcon} />
                </TouchableOpacity>
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search destination..."
                  placeholderTextColor="#94a3b8"
                  value={searchText}
                  onChangeText={fetchSuggestions}
                  onSubmitEditing={handleSearch}
                />
                {isSearching ? (
                  <View style={styles.searchIcon}><Text style={{ fontSize: 10 }}>...</Text></View>
                ) : (
                  <TouchableOpacity onPress={() => setShowSettings(true)}>
                    <Settings size={20} color="#64748b" style={styles.searchIcon} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Vehicle Selection */}
              <View style={styles.vehicleSelector}>
                <TouchableOpacity
                  style={[styles.vehicleOpt, vehicleType === 'car' && styles.vehicleOptActive]}
                  onPress={() => setVehicleType('car')}
                >
                  <Car size={18} color={vehicleType === 'car' ? '#fff' : '#64748b'} />
                  <Text style={[styles.vehicleText, vehicleType === 'car' && styles.vehicleTextActive]}>Car</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.vehicleOpt, vehicleType === 'bike' && styles.vehicleOptActive]}
                  onPress={() => setVehicleType('bike')}
                >
                  <Bike size={18} color={vehicleType === 'bike' ? '#fff' : '#64748b'} />
                  <Text style={[styles.vehicleText, vehicleType === 'bike' && styles.vehicleTextActive]}>Bike</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.vehicleOpt, vehicleType === 'walking' && styles.vehicleOptActive]}
                  onPress={() => setVehicleType('walking')}
                >
                  <Footprints size={18} color={vehicleType === 'walking' ? '#fff' : '#64748b'} />
                  <Text style={[styles.vehicleText, vehicleType === 'walking' && styles.vehicleTextActive]}>Walk</Text>
                </TouchableOpacity>
              </View>

              {/* Suggestions Box */}
              {suggestions.length > 0 && (
                <View style={styles.suggestionBox}>
                  <ScrollView keyboardShouldPersistTaps="handled">
                    {suggestions.map((item, index) => (
                      <TouchableOpacity
                        key={index}
                        style={styles.suggestionItem}
                        onPress={() => handleSelectSuggestion(item)}
                      >
                        <MapPin size={16} color="#94a3b8" style={{ marginRight: 10 }} />
                        <Text style={styles.suggestionText} numberOfLines={2}>{item.display_name}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              {/* Contribute Button */}
              <View style={styles.statsRow}>
                <TouchableOpacity
                  style={[styles.smallActionBtn, showHeatmap && styles.smallActionBtnActive]}
                  onPress={() => setShowHeatmap(!showHeatmap)}
                >
                  <Activity size={14} color={showHeatmap ? "#fff" : "#4f46e5"} />
                  <Text style={[styles.smallActionBtnText, showHeatmap && styles.smallActionBtnTextActive]}>
                    Heatmap
                  </Text>
                </TouchableOpacity>
                <View flex={1} />
                <TouchableOpacity
                  style={styles.contributeBtn}
                  onPress={openReportModal}
                >
                  <PlusCircle size={14} color="#fff" />
                  <Text style={styles.contributeBtnText}>Report Bad Road</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Report Modal / Overlay */}
          {showReportModal && (
            <View style={styles.reportOverlay}>
              <View style={styles.reportModal}>
                <View style={styles.reportHeader}>
                  <Text style={styles.reportTitle}>Crowdsource Road Info</Text>
                  <TouchableOpacity onPress={() => setShowReportModal(false)}>
                    <X size={20} color="#64748b" />
                  </TouchableOpacity>
                </View>
                {selectedFragment ? (
                  <View style={styles.selectedFragmentInfo}>
                    <Text style={styles.selectedFragmentLabel}>Selected Segment:</Text>
                    <Text style={styles.selectedFragmentName}>
                      {selectedFragment.street_name} (ID: {selectedFragment.id.split(':')[1]})
                    </Text>
                    <TouchableOpacity onPress={() => setSelectedFragment(null)} style={styles.clearFragmentBtn}>
                      <Text style={styles.clearFragmentText}>Deselect</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.advancedReportFields}>
                    <TouchableOpacity
                      style={[styles.advancedReportTab, isSegmentMode && styles.advancedReportTabActive]}
                      onPress={() => setIsSegmentMode(!isSegmentMode)}
                    >
                      <Layers size={20} color={isSegmentMode ? "#fff" : "#64748b"} />
                      <Text style={[styles.advancedReportTabText, isSegmentMode && styles.advancedReportTabTextActive]}>
                        {isSegmentMode ? "Segment Mode: ON" : "Point Mode"}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.photoBtn} onPress={pickImage}>
                      <Camera size={20} color="#64748b" />
                      <Text style={styles.photoBtnText}>{reportImage ? "Change Photo" : "Add Photo"}</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {isSegmentMode && (
                  <TouchableOpacity
                    style={[styles.locationSelectBtn, isSelectingLocation && styles.locationSelectBtnActive]}
                    onPress={() => setIsSelectingLocation(!isSelectingLocation)}
                  >
                    <MapIcon size={18} color={isSelectingLocation ? "#fff" : "#4f46e5"} />
                    <Text style={[styles.locationSelectBtnText, isSelectingLocation && styles.locationSelectBtnTextActive]}>
                      {reportEndLocation ? "Update End Point" : (isSelectingLocation ? "Tapping Map..." : "Select End Point on Map")}
                    </Text>
                  </TouchableOpacity>
                )}

                {reportImage && (
                  <View style={styles.imagePreviewContainer}>
                    <Image source={{ uri: reportImage }} style={styles.imagePreview} />
                    <TouchableOpacity style={styles.imageRemoveBtn} onPress={() => setReportImage(null)}>
                      <X size={14} color="#fff" />
                    </TouchableOpacity>
                  </View>
                )}

                <View style={styles.reportOptions}>
                  <TouchableOpacity style={styles.reportOpt} onPress={() => handleReportIssue('Pothole')}>
                    <AlertTriangle size={24} color="#ef4444" />
                    <Text style={styles.reportOptText}>Pothole</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.reportOpt} onPress={() => handleReportIssue('Construction')}>
                    <Hammer size={24} color="#f59e0b" />
                    <Text style={styles.reportOptText}>Work Zone</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.reportOpt} onPress={() => handleReportIssue('Bad Road')}>
                    <Activity size={24} color="#6366f1" />
                    <Text style={styles.reportOptText}>Rough Road</Text>
                  </TouchableOpacity>
                </View>
                {isReporting && <Text style={styles.reportingStatus}>Sending to community...</Text>}
              </View>
            </View>
          )}

          <View style={styles.spacer} />

          {/* Bottom Card */}
          {!isNavigating && (
            <View style={styles.bottomSection}>
              {destination ? (
                <View style={styles.routeCard}>
                  <View style={styles.routeInfo}>
                    <View style={styles.routeMeta}>
                      <Text style={styles.routeDestinationText}>Selected Point</Text>
                      <Text style={styles.routeSubText}>
                        {isRouting ? 'Finding smoothest path...' :
                          `${(routeData?.distance / 1000 || 0).toFixed(1)} km • Validated by ${routeData?.trips_validated || 0} journeys`}
                      </Text>
                    </View>
                    <View style={styles.comfortBadge}>
                      <Text style={styles.comfortBadgeTitle}>COMFORT</Text>
                      <Text style={[styles.comfortBadgeVal, { color: routeData?.comfort_score > 0.8 ? '#10b981' : '#f59e0b' }]}>
                        {routeData ? `${(routeData.comfort_score * 100).toFixed(0)}%` : '--'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={[styles.primaryAction, (isRouting || !routeData) && { opacity: 0.6 }]}
                      onPress={startNavigationMode}
                      disabled={isRouting || !routeData}
                    >
                      {isRouting ? (
                        <Text style={styles.primaryActionText}>Calculating...</Text>
                      ) : (
                        <>
                          <Navigation size={20} color="#fff" />
                          <Text style={styles.primaryActionText}>Start Navigation</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.secondaryAction} onPress={clearRoute}>
                      <Text style={styles.secondaryActionText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          )}

          {/* Settings Modal */}
          {showSettings && (
            <View style={styles.reportOverlay}>
              <View style={styles.reportModal}>
                <View style={styles.reportHeader}>
                  <Text style={styles.reportTitle}>App Settings</Text>
                  <TouchableOpacity onPress={() => setShowSettings(false)}>
                    <X size={20} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <View style={styles.settingItem}>
                  <Text style={styles.settingLabel}>Backend Server URL</Text>
                  <TextInput
                    style={styles.settingInput}
                    value={backendUrl}
                    onChangeText={setBackendUrl}
                    placeholder="https://your-ngrok.ngrok-free.dev"
                  />
                  <TouchableOpacity
                    style={styles.healthBtn}
                    onPress={checkBackendHealth}
                    disabled={isHealthChecking}
                  >
                    <Text style={styles.healthBtnText}>
                      {isHealthChecking ? 'Checking...' : 'Verify Connection'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.settingItem, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                  <Text style={styles.settingLabel}>Voice Navigation</Text>
                  <TouchableOpacity
                    style={[styles.toggleBtn, isVoiceEnabled ? styles.toggleOn : styles.toggleOff]}
                    onPress={() => setIsVoiceEnabled(!isVoiceEnabled)}
                  >
                    <Text style={styles.toggleText}>{isVoiceEnabled ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.primaryAction}
                  onPress={() => setShowSettings(false)}
                >
                  <Text style={styles.primaryActionText}>Save & Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Global Loading Overlay */}
          {(isSearching || isRouting) && (
            <View style={styles.loadingOverlay}>
              <View style={styles.loadingBox}>
                <ActivityIndicator size="large" color="#4f46e5" />
                <Text style={styles.loadingText}>
                  {isRouting ? 'Finding Smoothest Path...' : 'Searching...'}
                </Text>
              </View>
            </View>
          )}

          {/* Error Boundary / App Error Overlay */}
          {appError && (
            <View style={styles.reportOverlay}>
              <View style={styles.reportModal}>
                <AlertTriangle size={48} color="#ef4444" style={{ alignSelf: 'center', marginBottom: 15 }} />
                <Text style={[styles.reportTitle, { textAlign: 'center' }]}>Critical Error</Text>
                <Text style={[styles.reportSub, { textAlign: 'center' }]}>{appError}</Text>
                <TouchableOpacity
                  style={styles.primaryAction}
                  onPress={() => setAppError(null)}
                >
                  <Text style={styles.primaryActionText}>Try Again</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </SafeAreaView>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  map: { ...StyleSheet.absoluteFillObject },
  contentOverlay: { flex: 1, paddingHorizontal: 16 },
  spacer: { flex: 1 },

  // --- Search Bar ---
  searchContainer: { marginTop: 10, alignItems: 'center' },
  searchBar: {
    width: '100%',
    height: 54,
    backgroundColor: '#fff',
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 5,
  },
  searchIcon: { marginRight: 12 },
  searchInput: { flex: 1, fontSize: 16, color: '#1e293b', fontWeight: '500' },

  vehicleSelector: {
    flexDirection: 'row',
    marginTop: 15,
    backgroundColor: '#f1f5f9',
    borderRadius: 15,
    padding: 4,
    width: '100%',
  },
  vehicleOpt: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    gap: 6,
  },
  vehicleOptActive: {
    backgroundColor: '#4f46e5',
  },
  vehicleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
  },
  vehicleTextActive: {
    color: '#fff',
  },

  suggestionBox: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 20,
    marginTop: 8,
    padding: 10,
    maxHeight: 250,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 10,
    zIndex: 1000,
  },
  suggestionItem: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  suggestionText: {
    flex: 1,
    fontSize: 14,
    color: '#475569',
    fontWeight: '500',
  },

  statsPill: {
    marginTop: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.1)',
  },
  statsPillText: { marginLeft: 6, fontSize: 11, fontWeight: '700', color: '#6366f1' },

  // --- Navigation UI ---
  navHeader: {
    backgroundColor: '#1e293b',
    borderRadius: 20,
    marginTop: 10,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 15,
  },
  navIconBox: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#10b981', justifyContent: 'center', alignItems: 'center', marginRight: 15 },
  navTextBox: { flex: 1 },
  navInstructText: { color: '#fff', fontSize: 20, fontWeight: '900' },
  navDistText: { color: '#94a3b8', fontSize: 16, fontWeight: '700' },
  navComfortPill: {
    marginLeft: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)'
  },
  navComfortText: { color: '#10b981', fontSize: 11, fontWeight: '800', marginLeft: 4 },
  navCloseBtn: { padding: 10 },

  // --- Bottom Section ---
  bottomSection: { marginBottom: 20 },

  liveDashboard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 15,
    elevation: 10,
  },
  liveStat: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  statIconBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  liveStatLabel: { fontSize: 9, fontWeight: '800', color: '#94a3b8', letterSpacing: 0.5 },
  liveStatVal: { fontSize: 20, fontWeight: '900', color: '#1e293b' },
  liveDivider: { width: 1, height: 30, backgroundColor: '#f1f5f9', marginHorizontal: 15 },

  routeCard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 15,
    elevation: 10,
  },
  routeInfo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 },
  routeMeta: { flex: 1 },
  routeDestinationText: { fontSize: 18, fontWeight: '900', color: '#1e293b' },
  routeSubText: { fontSize: 13, color: '#64748b', marginTop: 4, fontWeight: '500' },
  comfortBadge: { alignItems: 'flex-end' },
  comfortBadgeTitle: { fontSize: 10, fontWeight: '800', color: '#94a3b8' },
  comfortBadgeVal: { fontSize: 24, fontWeight: '900' },

  actionRow: { flexDirection: 'row', gap: 12 },
  primaryAction: { flex: 2, height: 56, backgroundColor: '#4f46e5', borderRadius: 16, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  primaryActionText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  secondaryAction: { flex: 1, height: 56, backgroundColor: '#f1f5f9', borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  secondaryActionText: { color: '#475569', fontSize: 16, fontWeight: '800' },

  // --- Markers ---
  userMarker: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  userMarkerArrowShadow: { position: 'absolute', width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.1)', top: 12 },
  userMarkerPulseContainer: { width: 30, height: 30, justifyContent: 'center', alignItems: 'center' },
  userMarkerInner: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#4f46e5', borderWidth: 2, borderColor: '#fff' },
  userMarkerPulse: { position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(79, 70, 229, 0.2)' },
  destMarker: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5
  },
  statsRow: { flexDirection: 'row', marginTop: 10, justifyContent: 'space-between', alignItems: 'center' },
  contributeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4f46e5',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3
  },
  contributeBtnText: { color: '#fff', fontSize: 12, fontWeight: '600', marginLeft: 4 },
  reportOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2000
  },
  reportModal: {
    backgroundColor: '#fff',
    width: width * 0.85,
    padding: 20,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 15,
    elevation: 10
  },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 },
  reportTitle: { fontSize: 18, fontWeight: 'bold', color: '#1e293b' },
  reportSub: { fontSize: 14, color: '#64748b', marginBottom: 20 },
  reportOptions: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 10 },
  reportOpt: { alignItems: 'center', padding: 10 },
  reportOptText: { marginTop: 8, fontSize: 12, color: '#475569', fontWeight: '500' },
  reportingStatus: { textAlign: 'center', marginTop: 10, color: '#4f46e5', fontSize: 12, fontWeight: '600' },
  recenterBtn: {
    position: 'absolute',
    left: 16,
    bottom: 280,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 1000
  },
  recenterText: {
    color: '#4f46e5',
    fontWeight: '800',
    fontSize: 14,
  },
  loadingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(255,255,255,0.7)', justifyContent: 'center', alignItems: 'center', zIndex: 3000 },
  loadingBox: { backgroundColor: '#fff', padding: 30, borderRadius: 20, alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 20, elevation: 15 },
  loadingText: { marginTop: 15, fontSize: 16, fontWeight: '700', color: '#1e293b' },
  settingItem: { marginBottom: 20 },
  settingLabel: { fontSize: 14, fontWeight: '700', color: '#64748b', marginBottom: 8 },
  settingInput: { backgroundColor: '#f1f5f9', padding: 12, borderRadius: 10, fontSize: 14, color: '#1e293b' },
  healthBtn: { marginTop: 8, alignSelf: 'flex-start' },
  healthBtnText: { color: '#4f46e5', fontSize: 12, fontWeight: '700' },
  toggleBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 15 },
  toggleOn: { backgroundColor: '#10b981' },
  toggleOff: { backgroundColor: '#94a3b8' },
  toggleText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  floatingSpeedometer: {
    position: 'absolute',
    left: 20,
    bottom: 300,
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#4f46e5',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 1000,
  },
  floatingSpeedVal: {
    fontSize: 22,
    fontWeight: '900',
    color: '#1e293b',
  },
  floatingSpeedUnit: {
    fontSize: 9,
    fontWeight: '800',
    color: '#64748b',
    marginTop: -2,
  },
  tutorialOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 4000,
  },
  tutorialCard: {
    backgroundColor: '#fff',
    width: width * 0.85,
    borderRadius: 24,
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 20,
  },
  tutorialHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  tutorialTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#1e293b',
  },
  skipBtn: {
    padding: 4,
  },
  skipBtnText: {
    color: '#64748b',
    fontSize: 14,
    fontWeight: '700',
  },
  tutorialBody: {
    fontSize: 16,
    color: '#475569',
    lineHeight: 24,
    marginBottom: 24,
    fontWeight: '500',
  },
  tutorialFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepIndicator: {
    flexDirection: 'row',
    gap: 6,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#cbd5e1',
  },
  stepDotActive: {
    backgroundColor: '#4f46e5',
    width: 20,
  },
  nextBtn: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  nextBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  fragmentMarker: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  fragmentMarkerSelected: {
    borderColor: '#4f46e5',
    borderWidth: 3,
    transform: [{ scale: 1.2 }],
  },
  fragmentMarkerInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  selectedFragmentInfo: {
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  selectedFragmentLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  selectedFragmentName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 2,
  },
  clearFragmentBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  clearFragmentText: {
    color: '#ef4444',
    fontSize: 12,
    fontWeight: '700',
  },
  heatmapPoint: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  mapActionBtnActive: {
    backgroundColor: '#4f46e5',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 15,
    width: '100%',
  },
  smallActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  smallActionBtnActive: {
    backgroundColor: '#4f46e5',
    borderColor: '#4f46e5',
  },
  smallActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4f46e5',
  },
  smallActionBtnTextActive: {
    color: '#fff',
  },
});
