extends Node3D
# Standalone native comparator; no network, account, external assets or analytics.
const COINS = [Vector2(-6,-4),Vector2(-3,2),Vector2(0,-4),Vector2(3,2),Vector2(6,-4),Vector2(0,5)]
const DURATION = 60.0
var avatar: MeshInstance3D
var markers: Array[MeshInstance3D] = []
var score := 0
var cap := 30
var elapsed := 0.0
var running := false
var samples: Array[float] = []
var window_samples: Array[float] = []
var ui_elapsed := 0.0
var info: Label
var result: Label
var fps_select: OptionButton
var start_button: Button
var move_buttons: Array[Button] = []
var camera: Camera3D
var last_frame_us := 0
var last_result: Dictionary = {}

func material(color: Color) -> StandardMaterial3D:
 var m := StandardMaterial3D.new()
 m.albedo_color = color
 m.roughness = 1.0
 return m

func box(size: Vector3, pos: Vector3, mat: StandardMaterial3D) -> MeshInstance3D:
 var mesh := BoxMesh.new()
 mesh.size = size
 var obj := MeshInstance3D.new()
 obj.mesh = mesh
 obj.material_override = mat
 add_child(obj)
 obj.position = pos
 return obj

func make_button(parent: Control, title: String, action: Callable) -> Button:
 var b := Button.new()
 b.text = title
 b.custom_minimum_size = Vector2(65,44)
 b.pressed.connect(action)
 parent.add_child(b)
 return b

func _ready() -> void:
 Engine.max_fps = cap
 var environment := WorldEnvironment.new()
 var env := Environment.new()
 env.background_mode = Environment.BG_COLOR
 env.background_color = Color(0.27,0.36,0.48)
 env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
 env.ambient_light_color = Color.WHITE
 env.ambient_light_energy = 0.65
 environment.environment = env
 add_child(environment)
 var sun := DirectionalLight3D.new()
 sun.rotation_degrees = Vector3(-50,-30,0)
 sun.shadow_enabled = false
 add_child(sun)
 box(Vector3(20,0.1,20),Vector3(0,-0.05,0),material(Color(0.32,0.65,0.37)))
 box(Vector3(7,3,3),Vector3(0,1.5,-7),material(Color(0.85,0.7,0.45)))
 var blocks := material(Color(0.6,0.6,0.8))
 for i in range(25):
  box(Vector3.ONE,Vector3(-8+(i%5)*4,0.5,8-floori(i/5.0)*2),blocks)
 var gold := material(Color(1,0.75,0.05))
 for point in COINS:
  var m := MeshInstance3D.new()
  var sphere := SphereMesh.new()
  sphere.radius = 0.225
  sphere.height = 0.45
  sphere.radial_segments = 8
  sphere.rings = 4
  m.mesh = sphere
  m.material_override = gold
  add_child(m)
  m.position = Vector3(point.x,0.45,-point.y)
  markers.append(m)
 avatar = box(Vector3(0.7,1.6,0.7),Vector3(-2,0.8,0),material(Color(0.15,0.4,0.95)))
 camera = Camera3D.new()
 add_child(camera)
 camera.position = Vector3(0,12,20.7846)
 camera.look_at(Vector3.ZERO)
 camera.current = true
 var layer := CanvasLayer.new()
 add_child(layer)
 var panel := PanelContainer.new()
 layer.add_child(panel)
 panel.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
 panel.offset_top = -190
 var controls := VBoxContainer.new()
 panel.add_child(controls)
 info = Label.new()
 controls.add_child(info)
 var row := HBoxContainer.new()
 controls.add_child(row)
 fps_select = OptionButton.new()
 for n in [20,30,60]:
  fps_select.add_item(str(n)+" FPS",n)
 fps_select.select(1)
 fps_select.item_selected.connect(_change_cap)
 row.add_child(fps_select)
 start_button = make_button(row,"Run 60s",_start)
 make_button(row,"Stop",_stop)
 make_button(row,"Reset",_reset)
 make_button(row,"Save JSON",_save)
 var movement := HBoxContainer.new()
 controls.add_child(movement)
 move_buttons.append(make_button(movement,"Up",func(): _step(Vector2(0,1))))
 move_buttons.append(make_button(movement,"Left",func(): _step(Vector2(-1,0))))
 move_buttons.append(make_button(movement,"Down",func(): _step(Vector2(0,-1))))
 move_buttons.append(make_button(movement,"Right",func(): _step(Vector2(1,0))))
 result = Label.new()
 result.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
 controls.add_child(result)
 result.text = "Collect six gold markers; run the scripted benchmark. No server."
 _reset()
 if DisplayServer.get_name() == "headless":
  print("Schoolday native comparator loaded")
  get_tree().quit()

func _change_cap(index: int) -> void:
 cap = fps_select.get_item_id(index)
 Engine.max_fps = cap

func _step(direction: Vector2) -> void:
 if running:
  return
 avatar.position.x = clampf(avatar.position.x + direction.x*0.5,-9,9)
 avatar.position.z = clampf(avatar.position.z - direction.y*0.5,-9,9)
 for m in markers:
  if m.visible and Vector2(m.position.x,m.position.z).distance_to(Vector2(avatar.position.x,avatar.position.z)) < 0.8:
   m.hide()
   score += 1

func _reset() -> void:
 if running:
  return
 avatar.position = Vector3(-2,0.8,0)
 score = 0
 for marker in markers:
  marker.show()

func _lock_controls(locked: bool) -> void:
 fps_select.disabled = locked
 start_button.disabled = locked
 for b in move_buttons:
  b.disabled = locked

func _start() -> void:
 if running:
  return
 _reset()
 samples.clear()
 elapsed = 0
 last_frame_us = 0
 last_result.clear()
 running = true
 _lock_controls(true)
 result.text = "Benchmark running — keep app foregrounded."

func _stop() -> void:
 if running:
  running = false
  _lock_controls(false)
  result.text = "Benchmark interrupted. Restart for valid results."

func stats(values: Array[float]) -> Dictionary:
 if values.is_empty():
  return {"frames":0,"averageFps":0.0,"p95Ms":0.0}
 var sorted := values.duplicate()
 sorted.sort()
 var total := 0.0
 for v in values:
  total += v
 return {"frames":values.size(),"averageFps":snappedf(1000.0*values.size()/total,0.1),"p95Ms":snappedf(sorted[ceili(values.size()*0.95)-1],0.1)}

func _process(delta: float) -> void:
 var now := Time.get_ticks_usec()
 var ms := (now-last_frame_us)/1000.0 if last_frame_us > 0 else 0.0
 last_frame_us = now
 if ms > 0:
  window_samples.append(ms)
 if running:
  elapsed += ms/1000.0
  if ms > 0:
   samples.append(ms)
  avatar.position.x = 6*cos(elapsed*PI/10)
  avatar.position.z = -5*sin(elapsed*PI/10)
  if elapsed >= DURATION:
   running = false
   _lock_controls(false)
   last_result = stats(samples)
   last_result.merge({"engine":"Godot","renderer":RenderingServer.get_current_rendering_method(),"cap":cap,"seconds":elapsed,"width":get_viewport().get_visible_rect().size.x,"height":get_viewport().get_visible_rect().size.y,"startBattery":null,"endBattery":null})
   result.text = "Measured: "+str(last_result)
 ui_elapsed += delta
 if ui_elapsed >= 0.5:
  var live := stats(window_samples)
  info.text = "Godot | FPS "+str(live.averageFps)+" | P95 "+str(live.p95Ms)+" ms | Gold "+str(score)+"/6"+(" | "+str(floori(elapsed))+"/60s" if running else "")
  ui_elapsed = 0
  window_samples.clear()

func _notification(what: int) -> void:
 if what == NOTIFICATION_APPLICATION_PAUSED or what == NOTIFICATION_APPLICATION_FOCUS_OUT:
  if is_instance_valid(info):
   _stop()
   Engine.max_fps = 5
   last_frame_us = 0
 elif what == NOTIFICATION_APPLICATION_RESUMED or what == NOTIFICATION_APPLICATION_FOCUS_IN:
  Engine.max_fps = cap
  last_frame_us = 0

func _save() -> void:
 if last_result.is_empty():
  result.text = "Complete a benchmark before saving."
  return
 var file := FileAccess.open("user://schoolday-world-benchmark.json",FileAccess.WRITE)
 if file:
  file.store_string(JSON.stringify(last_result,"  "))
  result.text = "Saved: "+ProjectSettings.globalize_path("user://schoolday-world-benchmark.json")
 else:
  result.text = "Unable to save benchmark."
