package com.connect.messenger

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.telecom.CallAudioState

/** Scoped, app-owned audio for older devices with no declared Telecom support.
 * No recording here: the existing visible-answer/dial permission gate and
 * the same WebRTC peer remain the only path to microphone access. */
internal class ConnectAppCallAudio(context:Context, private val handler:Handler) {
    private val audio=context.getSystemService(AudioManager::class.java)
    private var request:AudioFocusRequest?=null
    private var previousMode:Int?=null
    private var previousSpeaker=false
    private var previousDevice:AudioDeviceInfo?=null
    private var selectedDeviceId:Int?=null
    private var selectedSpeaker:Boolean?=null
    private var generation=0
    fun idle()=audio.mode==AudioManager.MODE_NORMAL
    fun ownsMode()=request!=null&&audio.mode==AudioManager.MODE_IN_COMMUNICATION
    private fun routeFor(device:AudioDeviceInfo):Int {
        if(Build.VERSION.SDK_INT>=31&&device.type in listOf(AudioDeviceInfo.TYPE_BLUETOOTH_SCO,AudioDeviceInfo.TYPE_BLE_HEADSET))return CallAudioState.ROUTE_BLUETOOTH
        return when(device.type){
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> CallAudioState.ROUTE_SPEAKER
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> CallAudioState.ROUTE_EARPIECE
            AudioDeviceInfo.TYPE_WIRED_HEADSET,AudioDeviceInfo.TYPE_WIRED_HEADPHONES,AudioDeviceInfo.TYPE_USB_HEADSET -> CallAudioState.ROUTE_WIRED_HEADSET
            else -> 0
        }
    }
    private fun devices():List<AudioDeviceInfo> =
        if(Build.VERSION.SDK_INT>=31)audio.availableCommunicationDevices else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    fun routes():Int=devices().fold(0){mask,device->mask or routeFor(device)}
    fun preferred(mask:Int):Int = listOf(CallAudioState.ROUTE_BLUETOOTH,CallAudioState.ROUTE_WIRED_HEADSET,CallAudioState.ROUTE_EARPIECE,CallAudioState.ROUTE_SPEAKER).firstOrNull{mask and it!=0}?:0
    fun select(route:Int):Boolean {
        if(!ownsMode()||route==0||routes() and route==0)return false
        return try{
            if(Build.VERSION.SDK_INT>=31){
                val device=devices().firstOrNull{routeFor(it)==route}?:return false
                if(!audio.setCommunicationDevice(device))return false
                selectedDeviceId=device.id
            }else{
                audio.isSpeakerphoneOn=route==CallAudioState.ROUTE_SPEAKER
                selectedSpeaker=audio.isSpeakerphoneOn
            }
            true
        }catch(_:Exception){false}
    }
    fun acquire(onFocus:(Int)->Unit):Boolean {
        if(request!=null)return ownsMode()
        if(!idle())return false
        val token=++generation
        val next=AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAcceptsDelayedFocusGain(false).setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener({ change -> if(token==generation&&request!=null)onFocus(change) },handler).build()
        return try{
            if(audio.requestAudioFocus(next)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)return false
            request=next
            // Recheck after the system grants focus; never override another call's mode.
            if(!idle()){release();return false}
            previousMode=audio.mode;previousSpeaker=audio.isSpeakerphoneOn
            if(Build.VERSION.SDK_INT>=31)previousDevice=audio.communicationDevice
            audio.mode=AudioManager.MODE_IN_COMMUNICATION
            if(!ownsMode()){release();return false}
            true
        }catch(_:Exception){release();false}
    }
    fun release(){
        generation++
        val old=request;request=null
        if(old==null)return
        try{
            if(previousMode!=null&&audio.mode==AudioManager.MODE_IN_COMMUNICATION){
                if(Build.VERSION.SDK_INT>=31){
                    if(selectedDeviceId!=null&&audio.communicationDevice?.id==selectedDeviceId){
                        val restore=previousDevice?.let{previous->audio.availableCommunicationDevices.firstOrNull{it.id==previous.id}}
                        if(restore==null||!audio.setCommunicationDevice(restore))audio.clearCommunicationDevice()
                    }
                }else if(selectedSpeaker!=null&&audio.isSpeakerphoneOn==selectedSpeaker)audio.isSpeakerphoneOn=previousSpeaker
                audio.mode=previousMode!!
            }
        }finally{
            previousMode=null;previousDevice=null;selectedDeviceId=null;selectedSpeaker=null
            audio.abandonAudioFocusRequest(old)
        }
    }
}
